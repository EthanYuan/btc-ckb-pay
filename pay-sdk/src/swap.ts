import { ccc, mol } from "@ckb-ccc/core";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { Transaction } from "@scure/btc-signer";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import { ABS, asset, ensure, EXIT, goodSpore, move } from "./order.js";
import {
  agreementHash,
  checkBundle,
  checkSecret,
  fundingScript,
  saveBundle,
  swapLock,
  validate,
  type Agreement,
  type Bundle,
  type SwapConfig,
} from "./agreement.js";
import type { Journal } from "./wallet.js";

export type Clocks = {
  local: number;
  tip: number;
  bitcoinMedian: number;
  ckbMedian: number;
};
export type FundingCell = {
  raw: ccc.Hex;
  vout: number;
  confirmations: number;
  live: boolean;
};
export type LockedSpore = {
  cell: ccc.Cell;
  confirmations: number;
  live: boolean;
};
export function swapClocks(o: Agreement, c: Clocks) {
  ensure(
    [c.local, c.tip, c.bitcoinMedian, c.ckbMedian].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ),
    "invalid clocks",
  );
  const later = Math.max(c.local, c.tip);
  return {
    canDeposit: c.local < o.lockBy && later <= o.ckbRefund - 10800,
    canClaim: later < o.ckbRefund - 3600,
    canRefundSpore: c.ckbMedian >= o.ckbRefund,
    canRefundBitcoin: c.bitcoinMedian > o.btcRefund,
    sellerSeconds: Math.min(
      o.btcRefund - c.bitcoinMedian,
      o.btcRefund - 7200 - c.local,
    ),
  };
}
export function fundingPoint(o: Agreement, f: FundingCell) {
  const tx = parseBitcoin(f.raw),
    out = tx.outputs[f.vout];
  ensure(
    out &&
      out.script === fundingScript(o).script &&
      out.amount === BigInt(o.amount),
    "wrong Bitcoin funding",
  );
  return { txid: tx.txid, vout: f.vout };
}
function asParty(p: SwapConfig, b: Bundle) {
  const digest = agreementHash(b.deal);
  checkBundle(p, b, digest);
  ensure(b.verified === digest, "unverified agreement");
}
export function checkSpore(
  p: SwapConfig,
  o: Agreement,
  cell: ccc.Cell,
  locked: boolean,
) {
  const output = cell.cellOutput;
  ensure(
    goodSpore(output.type, cell.outputData, p.spore) &&
      ccc.hexFrom(output.type!.toBytes()) === o.type &&
      ccc.hashCkb(cell.outputData) === o.dataHash,
    "wrong Spore",
  );
  const required = locked ? swapLock(p, o) : ccc.Script.fromBytes(o.seller);
  ensure(output.lock.eq(required), "wrong Spore lock");
}
export function sporeDeposit(
  p: SwapConfig,
  b: Bundle,
  source: ccc.Cell,
  f: FundingCell,
  c: Clocks,
) {
  asParty(p, b);
  const o = b.deal;
  ensure(
    b.role === "seller" &&
      f.live &&
      f.confirmations >= o.depth &&
      swapClocks(o, c).canDeposit,
    "late or unconfirmed funding",
  );
  fundingPoint(o, f);
  checkSpore(p, o, source, false);
  const output = ccc.CellOutput.from({
    lock: swapLock(p, o),
    type: source.cellOutput.type,
    capacity: source.cellOutput.capacity,
  });
  const minimum =
    BigInt(output.occupiedSize + ccc.bytesFrom(source.outputData).length) *
    100000000n;
  if (output.capacity < minimum) output.capacity = minimum;
  const tx = ccc.Transaction.from({
    outputs: [output],
    outputsData: [source.outputData],
  });
  tx.addInput(source);
  asset(tx, p, source, output);
  return tx;
}
export function claimSpore(
  p: SwapConfig,
  b: Bundle,
  current: LockedSpore,
  c: Clocks,
  fee: bigint,
  vault: Journal,
) {
  asParty(p, b);
  const o = b.deal;
  ensure(
    b.role === "buyer" &&
      current.live &&
      current.confirmations >= o.confirmations &&
      swapClocks(o, c).canClaim,
    "claim window closed or unconfirmed",
  );
  checkSpore(p, o, current.cell, true);
  checkSecret(o, b.secret);
  const witness = ccc.hexFrom(
    ccc.bytesConcat([0, 0, 0, 0], mol.Bytes.encode(b.secret)),
  );
  const tx = move(
    current.cell,
    p.htlc,
    p,
    ccc.Script.fromBytes(o.buyer),
    fee,
    BigInt(o.maxFee),
    0n,
    witness,
  );
  // Returning the witness can disclose it to an RPC, a fee sponsor or the mempool.
  saveBundle(b, { observedAt: c.local, disclosure: "possiblyPublic" }, vault);
  return tx;
}
export function refundSpore(
  p: SwapConfig,
  o: Agreement,
  current: LockedSpore,
  c: Clocks,
  fee: bigint,
) {
  validate(p, o);
  ensure(
    current.live && swapClocks(o, c).canRefundSpore,
    "refund not available",
  );
  checkSpore(p, o, current.cell, true);
  return move(
    current.cell,
    p.htlc,
    p,
    ccc.Script.fromBytes(o.seller),
    fee,
    BigInt(o.maxFee),
    ABS | BigInt(o.ckbRefund),
    EXIT,
  );
}
export function observeSecret(
  b: Bundle,
  point: ccc.OutPointLike,
  tx: ccc.Transaction,
  now: number,
  vault: Journal,
) {
  const i = tx.inputs.findIndex((input) => input.previousOutput.eq(point));
  ensure(i !== -1 && Number.isSafeInteger(now) && now > 0, "unrelated spend");
  const raw = tx.getWitnessArgs(i)?.lock;
  ensure(
    raw && raw.startsWith("0x0000000020000000") && raw.length === 82,
    "invalid claim",
  );
  const secret = ccc.hexFrom(ccc.bytesFrom(raw).slice(8));
  checkSecret(b.deal, secret);
  saveBundle(
    b,
    { secret, observedAt: now, disclosure: "possiblyPublic" },
    vault,
  );
}
export function bitcoinSpend(
  p: SwapConfig,
  b: Bundle,
  f: FundingCell,
  destination: ccc.Hex,
  fee: bigint,
  c: Clocks,
) {
  asParty(p, b);
  const o = b.deal,
    refund = b.role === "buyer",
    point = fundingPoint(o, f),
    amount = BigInt(o.amount);
  ensure(
    f.live &&
      fee > 0n &&
      fee < amount &&
      /^0x(0014[0-9a-f]{40}|(0020|5120)[0-9a-f]{64}|76a914[0-9a-f]{40}88ac|a914[0-9a-f]{40}87)$/.test(
        destination,
      ),
    "invalid Bitcoin spend",
  );
  const status = swapClocks(o, c);
  if (refund) ensure(status.canRefundBitcoin, "Bitcoin refund not open");
  else checkSecret(o, b.secret);
  const script = ccc.bytesFrom(b.witnessScript);
  const tx = new Transaction({
    allowUnknownInputs: true,
    allowUnknownOutputs: true,
    lockTime: refund ? o.btcRefund : 0,
  });
  tx.addInput({
    txid: point.txid,
    index: point.vout,
    sequence: refund ? 0xfffffffe : 0xfffffffd,
    witnessUtxo: { amount, script: ccc.bytesFrom(fundingScript(o).script) },
  });
  tx.addOutput({ amount: amount - fee, script: ccc.bytesFrom(destination) });
  const digest = tx.preimageWitnessV0(0, script, 1, amount);
  const sig = ccc.bytesConcat(
    secp256k1.sign(digest, ccc.bytesFrom(b.privateKey), {
      format: "der",
      prehash: false,
    }),
    [1],
  );
  const branch = refund
    ? [new Uint8Array()]
    : [ccc.bytesFrom(b.secret!), Uint8Array.of(1)];
  tx.updateInput(0, { finalScriptWitness: [sig, ...branch, script] });
  const raw = ccc.hexFrom(tx.extract());
  return {
    raw,
    txid: parseBitcoin(raw).txid,
    competitionPossible: refund || status.canRefundBitcoin,
  };
}
