import {
  checkPaymentCommitment,
  paymentPsbt,
  paymentDigest,
  type Payment,
} from "./commitment.js";
import { ccc } from "@ckb-ccc/core";
import { Transaction } from "@scure/btc-signer";
import {
  checkPayer,
  parseBitcoin,
  type Funding,
  type Parsed,
} from "@ckb-ccc/bitcoin";
import {
  asset,
  draftOutput,
  ensure,
  EXIT,
  move,
  policy,
  proofCodec,
  realTime,
  reference,
  ZERO,
  type Profile,
  type Deployment,
  type Draft,
  type Order,
  type Quote,
} from "./order.js";

export function lockOrder(
  d: Deployment,
  a: Draft,
  q: Quote,
  original?: ccc.Cell,
) {
  const output = draftOutput(d, a);
  const tx = ccc.Transaction.from({ outputs: [output], outputsData: [a.data] });
  if (a.type) {
    ensure(
      original &&
        original.cellOutput.type?.eq(a.type) &&
        original.outputData === a.data &&
        original.cellOutput.lock.eq(q.seller),
      "wrong source asset",
    );
    tx.addInput(original);
    asset(tx, d, original, output);
  } else ensure(!original, "unexpected typed input");
  return tx;
}
const rpcScript = (s: ccc.Script) => ({
  code_hash: s.codeHash,
  hash_type: s.hashType,
  args: s.args,
});
const rpcPoint = (p: ccc.OutPoint) => ({
  tx_hash: p.txHash,
  index: ccc.numToHex(p.index),
});
export function instruction(p: Profile, o: Order, payment: Payment) {
  const t = o.terms;
  const recipient = payment.recipient
    ? ccc.Script.from(payment.recipient)
    : undefined;
  ensure(
    t.mode === 0 ? !recipient : !!recipient,
    "recipient required only for signed mode",
  );
  return {
    ckbNetwork: p.ckbGenesis,
    bitcoinGenesis: p.bitcoinGenesis,
    order: rpcPoint(o.cell.outPoint),
    orderBlockHash: o.blockHash,
    payeeScript: t.payeeScript,
    amountSats: String(t.amount),
    payVout: payment.vout,
    commitment: paymentDigest(reference(o), payment),
    payDeadlineHeight: t.deadline,
    minDepth: t.depth,
    reclaimWaitSeconds: String(t.wait),
    reclaimStallSeconds: String(t.stall),
    reclaimFallbackTime: realTime(t.fallback),
    recipientLock: recipient ? rpcScript(recipient) : undefined,
  };
}
export function planPayment(
  p: Profile,
  o: Order,
  q: Quote,
  funds: Funding[],
  fee: bigint,
  change: ccc.Hex,
) {
  const t = o.terms,
    chosen = t.mode === 1 && q.kind !== "request" ? q.buyer : undefined;
  const purpose = { vout: 0, recipient: chosen };
  const coins = funds.map((f) => {
    const tx = parseBitcoin(f.previousTx),
      out = tx.outputs[f.vout];
    ensure(out, "missing coin");
    return { f, out, id: tx.txid + ":" + f.vout };
  });
  const reserved = t.payerPkh !== ZERO;
  const first = reserved
    ? coins.find((c) => c.out.script === "0x0014" + t.payerPkh.slice(2))
    : undefined;
  ensure(!reserved || first, "no coin at the registered P2WPKH address");
  const selected: Funding[] = [],
    seen = new Set<string>();
  let total = 0n;
  for (const c of first ? [first, ...coins] : coins) {
    if (seen.has(c.id)) continue;
    if (chosen && !/^0x0014[0-9a-f]{40}$/.test(c.out.script)) continue;
    seen.add(c.id);
    selected.push(c.f);
    total += c.out.amount;
    if (total >= fee + t.amount) break;
  }
  ensure(total >= fee + t.amount && fee >= 0n, "insufficient spendable BTC");
  const outputs = [{ amount: t.amount, script: t.payeeScript }];
  if (total > t.amount + fee)
    outputs.push({ amount: total - t.amount - fee, script: change });
  const psbt = paymentPsbt(reference(o), purpose, selected, outputs, fee);
  const unsigned = Transaction.fromPSBT(ccc.bytesFrom(psbt), {
    allowUnknownOutputs: true,
  }).unsignedTx;
  const skeleton = move(
    o.cell,
    o.deployment.order,
    o.deployment,
    chosen ?? t.recipient!,
    0n,
    t.maxFee,
    0n,
    "0x",
  );
  const previous = first
    ? ccc.bytesFrom(parseBitcoin(first.f.previousTx).stripped).length
    : 0;
  // Reserve for the real proof, dependency, header, scriptSig growth and optional authorization.
  const deliveryBytes =
    skeleton.toBytes().length +
    unsigned.length +
    previous +
    policy(p).proofReserveBytes +
    256 +
    selected.length * 165 +
    (chosen ? chosen.toBytes().length + 160 : 0);
  return {
    instruction: instruction(p, o, purpose),
    psbt,
    selected,
    deliveryBytes,
    authVin: first ? 0 : undefined,
  };
}
export type Plan = ReturnType<typeof planPayment>;
export function relayJob(plan: Plan, bitcoinTxid: string, fee: bigint) {
  const { order, payVout, recipientLock } = plan.instruction;
  return {
    order,
    bitcoinTxid,
    payVout,
    authVin: plan.authVin,
    recipientLock,
    feeShannons: String(fee),
  };
}
export type Candidate = {
  raw: ccc.Hex;
  height: number | null;
  previous?: (ccc.Hex | undefined)[];
  recipient?: ccc.Script;
};
function findInput(
  tx: Parsed,
  previous: Candidate["previous"],
  pkh: ccc.Hex,
  signed: boolean,
) {
  if (pkh === ZERO && !signed)
    return { authVin: 0, previous: undefined, auth: undefined };
  for (const [i, prev] of (previous ?? []).entries()) {
    if (!prev) continue;
    try {
      const auth = checkPayer(tx, i, prev, pkh, signed);
      return { authVin: i, previous: parseBitcoin(prev).stripped, auth };
    } catch {
      /* another input may authorize the payment */
    }
  }
  throw Error("no authorized payment input");
}
export function matchPayment(o: Order, c: Candidate) {
  const t = o.terms,
    tx = parseBitcoin(c.raw);
  ensure(
    c.height === null ||
      (Number.isSafeInteger(c.height) &&
        c.height >= 0 &&
        c.height <= t.deadline),
    "late payment",
  );
  ensure(
    t.mode === 0
      ? !!t.recipient && !c.recipient
      : t.mode === 1 && !t.recipient && c.recipient && t.payerPkh !== ZERO,
    "invalid mode",
  );
  let payVout = -1;
  for (const [i, out] of tx.outputs.entries()) {
    if (out.script !== t.payeeScript || out.amount < t.amount) continue;
    try {
      checkPaymentCommitment(tx, reference(o), {
        vout: i,
        recipient: c.recipient,
      });
      payVout = i;
      break;
    } catch {
      /* same amount at a different index */
    }
  }
  ensure(payVout !== -1, "no matching payment");
  const { authVin, previous, auth } = findInput(
    tx,
    c.previous,
    t.payerPkh,
    t.mode === 1,
  );
  const authorization =
    auth && c.recipient ? { ...auth, recipient: c.recipient } : undefined;
  return { btcTx: tx.stripped, payVout, authVin, previous, authorization };
}
export function buildDelivery(
  o: Order,
  c: Candidate,
  v: { proof: ccc.Hex; dep: ccc.CellDep },
  fee: bigint,
) {
  ensure(
    c.height !== null && v.proof !== "0x",
    "unconfirmed payment or missing proof",
  );
  const m = matchPayment(o, c),
    w = ccc.hexFrom(
      ccc.bytesConcat(
        [0, 0, 0, 0],
        proofCodec.encode({ ...m, proof: v.proof }),
      ),
    );
  const tx = move(
    o.cell,
    o.deployment.order,
    o.deployment,
    c.recipient ?? o.terms.recipient!,
    fee,
    o.terms.maxFee,
    0n,
    w,
  );
  tx.headerDeps.push(o.blockHash);
  tx.addCellDeps(v.dep);
  ensure(tx.toBytes().length + 4 <= 512000, "oversized delivery");
  return tx;
}
/** Inspect only a spend already committed on the canonical CKB chain. */
export function inspectSpend(o: Order, tx: ccc.Transaction) {
  const i = tx.inputs.findIndex((input) =>
    input.previousOutput.eq(o.cell.outPoint),
  );
  if (i < 0) return undefined;
  const raw = tx.getWitnessArgs(i)?.lock;
  ensure(raw, "missing lock witness");
  const ckbTxHash = tx.hash();
  if (raw === EXIT) return { result: "reclaimed", ckbTxHash } as const;
  ensure(raw.startsWith("0x00000000"), "unknown spending branch");
  const m = proofCodec.decode(ccc.bytesFrom(raw).slice(4));
  const btc = parseBitcoin(m.btcTx),
    out = btc.outputs[m.payVout];
  ensure(
    out && out.amount >= o.terms.amount && out.script === o.terms.payeeScript,
    "wrong receipt output",
  );
  checkPaymentCommitment(btc, reference(o), {
    vout: m.payVout,
    recipient: m.authorization?.recipient,
  });
  const request =
    o.terms.payerPkh === ZERO &&
    !o.cell.cellOutput.type &&
    o.terms.recipient?.eq(o.terms.refund);
  return {
    result: request ? "receipt" : "delivered",
    ckbTxHash,
    btcTxid: btc.txid,
    payVout: m.payVout,
    amountSats: String(out.amount),
  } as const;
}
