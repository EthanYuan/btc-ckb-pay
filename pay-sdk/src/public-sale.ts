import { checkPaymentCommitment, paymentPsbt } from "./commitment.js";
import { ccc } from "@ckb-ccc/core";
import {
  checkPayer,
  parseBitcoin,
  type Funding,
  type Parsed,
  type Reference,
} from "@ckb-ccc/bitcoin";
import { Transaction } from "@scure/btc-signer";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { ensure } from "./order.js";

export type Sale = { seller: ccc.Script; anchor: Funding; price: bigint };
const SINGLE_ANYONECANPAY = 0x83;
const options = { allowUnknownOutputs: true };
export function saleScript(owner: ccc.Script): ccc.Hex {
  ensure(/^0x04[0-9a-f]{40}00$/.test(owner.args), "Bitcoin OmniLock required");
  return `0x0014${owner.args.slice(4, -2)}`;
}
export function saleCoin(s: Sale) {
  const prev = parseBitcoin(s.anchor.previousTx),
    out = prev.outputs[s.anchor.vout];
  ensure(
    out && out.script === saleScript(s.seller) && out.amount > 0n,
    "wrong listing coin",
  );
  ensure(
    s.price > 0n && out.amount + s.price <= 2100000000000000n,
    "invalid listing price",
  );
  return { prev, out, gross: out.amount + s.price };
}
function draft(s: Sale, fee?: bigint) {
  const { prev, out, gross } = saleCoin(s);
  const tx = new Transaction({ ...options, version: 2 });
  const script = ccc.bytesFrom(out.script);
  tx.addInput({
    txid: prev.txid,
    index: s.anchor.vout,
    sequence: 0xfffffffd,
    nonWitnessUtxo: ccc.bytesFrom(s.anchor.previousTx),
    witnessUtxo: { script, amount: out.amount },
    sighashType: fee === undefined ? SINGLE_ANYONECANPAY : 1,
  });
  if (fee !== undefined)
    ensure(fee > 0n && out.amount - fee >= 546n, "unsafe cancellation fee");
  tx.addOutput({
    amount: fee === undefined ? gross : out.amount - fee,
    script,
  });
  return tx;
}
export function sellerTemplate(s: Sale) {
  return ccc.hexFrom(draft(s).toPSBT());
}
export function cancellationTemplate(s: Sale, fee: bigint) {
  return ccc.hexFrom(draft(s, fee).toPSBT());
}

// The quote is untrusted. Rebuild the PSBT and retain only a verified signature.
function sellerSignature(s: Sale, signed: ccc.Hex) {
  const local = draft(s),
    quoted = Transaction.fromPSBT(ccc.bytesFrom(signed), options);
  ensure(
    ccc.hexFrom(quoted.unsignedTx) === ccc.hexFrom(local.unsignedTx),
    "seller template changed",
  );
  const input = quoted.getInput(0),
    pair = input.partialSig?.[0];
  ensure(
    input.sighashType === SINGLE_ANYONECANPAY &&
      pair &&
      input.partialSig?.length === 1 &&
      !input.finalScriptWitness &&
      !input.finalScriptSig,
    "one partial signature required",
  );
  const [key, sig] = pair;
  const pkh = ccc.hexFrom(ccc.btcEcdsaPublicKeyHash(key));
  ensure(
    key.length === 33 &&
      pkh.slice(2) === s.seller.args.slice(4, -2) &&
      sig.at(-1) === SINGLE_ANYONECANPAY,
    "wrong seller key or sighash",
  );
  const digest = local.preimageWitnessV0(
    0,
    ccc.bytesConcat("0x76a914", pkh, "0x88ac"),
    SINGLE_ANYONECANPAY,
    saleCoin(s).out.amount,
  );
  ensure(
    secp256k1.verify(sig.slice(0, -1), digest, key, {
      format: "der",
      prehash: false,
    }),
    "invalid seller signature",
  );
  return pair;
}
export function verifiedQuote(s: Sale, signed: ccc.Hex) {
  const local = draft(s);
  local.updateInput(0, { partialSig: [sellerSignature(s, signed)] });
  return ccc.hexFrom(local.toPSBT());
}
export function purchaseTemplate(
  s: Sale,
  ref: Reference,
  quote: ccc.Hex,
  coin: Funding,
  buyer: ccc.Script,
  fee: bigint,
) {
  const pair = sellerSignature(s, quote),
    { out, gross } = saleCoin(s);
  const funding = parseBitcoin(coin.previousTx).outputs[coin.vout];
  const script = saleScript(buyer);
  ensure(
    buyer.codeHash === s.seller.codeHash &&
      buyer.hashType === s.seller.hashType &&
      funding?.script === script,
    "wrong buyer identity",
  );
  const change = funding.amount - s.price - fee;
  ensure(fee > 0n && change >= 546n, "insufficient change");
  const raw = paymentPsbt(
    ref,
    { vout: 0, recipient: buyer },
    [
      { ...s.anchor, sequence: 0xfffffffd },
      { ...coin, sequence: 0xfffffffd },
    ],
    [
      { script: out.script, amount: gross },
      { script, amount: change },
    ],
    fee,
  );
  const tx = Transaction.fromPSBT(ccc.bytesFrom(raw), options);
  tx.updateInput(1, { sighashType: 1 });
  tx.updateInput(0, { sighashType: SINGLE_ANYONECANPAY, partialSig: [pair] });
  return ccc.hexFrom(tx.toPSBT());
}

/** Apply the same shape checks to the actual outspend, including after a replacement. */
export function classifyListingSpend(
  s: Sale,
  ref: Reference,
  tx: Parsed,
  previous?: ccc.Hex,
) {
  const { prev, out, gross } = saleCoin(s);
  const [anchor, buyer] = tx.inputs,
    [pay, change, tag] = tx.outputs;
  ensure(
    anchor?.txid === prev.txid &&
      anchor.vout === s.anchor.vout &&
      pay?.script === out.script,
    "unrelated listing spend",
  );
  if (!buyer) {
    ensure(
      tx.inputs.length === 1 &&
        tx.outputs.length === 1 &&
        pay.amount > 0n &&
        pay.amount < out.amount,
      "invalid cancellation",
    );
    return { kind: "cancel" as const, recipient: s.seller };
  }
  ensure(
    tx.inputs.length === 2 &&
      (buyer.txid !== anchor.txid || buyer.vout !== anchor.vout) &&
      tx.outputs.length === 3 &&
      pay.amount === gross &&
      change &&
      change.amount >= 546n &&
      /^0x0014[0-9a-f]{40}$/.test(change.script) &&
      tag?.amount === 0n &&
      previous,
    "invalid public purchase",
  );
  const pkh = ccc.hexFrom(ccc.bytesFrom(change.script).slice(2));
  const recipient = ccc.Script.from({
    codeHash: s.seller.codeHash,
    hashType: s.seller.hashType,
    args: ccc.bytesConcat([4], pkh, [0]),
  });
  checkPaymentCommitment(tx, ref, { vout: 0, recipient });
  const auth = checkPayer(tx, 1, previous, pkh, true);
  ensure(auth, "missing buyer authorization");
  return {
    kind: "purchase" as const,
    recipient,
    authorization: { recipient, ...auth },
    previous: parseBitcoin(previous).stripped,
  };
}
