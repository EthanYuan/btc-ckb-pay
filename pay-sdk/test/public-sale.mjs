import test from "node:test";
import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { Transaction } from "@scure/btc-signer";
import { parseBitcoin, assertSignedPsbt } from "@ckb-ccc/bitcoin";
import * as pay from "@btc-ckb/pay";

const hash = (n) => ccc.hexFrom(new Uint8Array(32).fill(n));
const ref = { outPoint: { txHash: hash(2), index: 1 }, blockHash: hash(3) };
const read = (psbt) =>
  Transaction.fromPSBT(ccc.bytesFrom(psbt), { allowUnknownOutputs: true });
function party(value) {
  const key = secp256k1.utils.randomSecretKey(),
    pkh = ccc.hexFrom(ccc.btcEcdsaPublicKeyHash(secp256k1.getPublicKey(key)));
  const owner = ccc.Script.from({
    codeHash: hash(7),
    hashType: "type",
    args: "0x04" + pkh.slice(2) + "00",
  });
  const tx = new Transaction();
  tx.addInput({ txid: hash(1).slice(2), index: 0 });
  tx.addOutput({
    script: ccc.bytesFrom("0x0014" + pkh.slice(2)),
    amount: value,
  });
  return {
    key,
    owner,
    coin: { previousTx: ccc.hexFrom(tx.unsignedTx), vout: 0 },
  };
}
function sign(raw, who, i, flag) {
  const tx = read(raw);
  tx.signIdx(who.key, i, [flag]);
  if (flag === 1) tx.finalize();
  return ccc.hexFrom(tx.toPSBT());
}
function fixture() {
  const seller = party(10000n),
    a = party(250000n),
    b = party(230000n);
  const terms = { anchor: seller.coin, price: 200000n, seller: seller.owner };
  const quote = sign(pay.sellerTemplate(terms), seller, 0, 131);
  return { seller, terms, quote, a, b };
}

test("O-03 O-04 O-05 O-12 two signed fills spend the same outpoint and deliver to different buyers", () => {
  const { terms, quote, a, b } = fixture();
  const payments = [a, b].map((buyer) => {
    const psbt = pay.purchaseTemplate(
      terms,
      ref,
      quote,
      buyer.coin,
      buyer.owner,
      500n,
    );
    const tx = assertSignedPsbt(psbt, sign(psbt, buyer, 1, 1));
    const result = pay.classifyListingSpend(
      terms,
      ref,
      tx,
      buyer.coin.previousTx,
    );
    assert.equal(result.kind, "purchase");
    assert(result.recipient.eq(buyer.owner));
    assert.equal(tx.inputs[0].witness[0].at(-1), 131);
    assert.equal(tx.inputs[1].witness[0].at(-1), 1);
    assert.equal(tx.outputs[0].amount, 210000n);
    assert.throws(() =>
      pay.classifyListingSpend(
        terms,
        { ...ref, blockHash: hash(5) },
        tx,
        buyer.coin.previousTx,
      ),
    );
    assert.throws(() =>
      pay.classifyListingSpend(terms, ref, tx, terms.anchor.previousTx),
    );
    assert.throws(() => pay.classifyListingSpend(terms, ref, tx));
    return tx;
  });
  assert.deepEqual(payments[0].inputs[0], payments[1].inputs[0]);
  assert.notEqual(payments[0].txid, payments[1].txid);
  assert.deepEqual(
    payments.map((p) => p.outputs[1].amount),
    [49500n, 29500n],
  );
  assert.notEqual(payments[0].outputs[2].script, payments[1].outputs[2].script);
});
test("O-06 cancellation spends only the listing coin and returns to its owner", () => {
  const { seller, terms } = fixture();
  const psbt = pay.cancellationTemplate(terms, 500n);
  const tx = assertSignedPsbt(psbt, sign(psbt, seller, 0, 1));
  assert.equal(tx.inputs.length, 1);
  assert.equal(tx.outputs[0].amount, 9500n);
  assert.equal(pay.classifyListingSpend(terms, ref, tx).kind, "cancel");
  for (const fee of [0n, 9500n, 10001n])
    assert.throws(() => pay.cancellationTemplate(terms, fee));
  for (const amount of [0n, 10000n, 210000n])
    assert.throws(() =>
      pay.classifyListingSpend(terms, ref, {
        ...tx,
        outputs: [{ ...tx.outputs[0], amount }],
      }),
    );
  assert.throws(() =>
    pay.classifyListingSpend(terms, ref, {
      ...tx,
      outputs: [...tx.outputs, ...tx.outputs],
    }),
  );
});
test("O-01 O-03 O-09 never trust the shared PSBT or the buyer funding metadata", () => {
  const { seller, terms, quote, a, b } = fixture();
  const buy = (
    t = terms,
    q = quote,
    coin = a.coin,
    owner = a.owner,
    fee = 500n,
  ) => pay.purchaseTemplate(t, ref, q, coin, owner, fee);
  assert.throws(() => buy({ ...terms, price: 200001n }));
  assert.throws(() => buy({ ...terms, seller: b.owner }));
  assert.throws(() => buy({ ...terms, anchor: b.coin }));
  assert.throws(() => buy(terms, pay.sellerTemplate(terms)));
  assert.throws(() => buy(terms, quote, a.coin, b.owner));
  assert.throws(() => buy(terms, quote, seller.coin, seller.owner));
  assert.throws(() => buy(terms, quote, a.coin, a.owner, 49455n));
  assert.throws(() => buy(terms, quote, a.coin, a.owner, 0n));
  for (const price of [0n, -1n, 2100000000000000n])
    assert.throws(() => pay.sellerTemplate({ ...terms, price }));
  const partial = read(quote).getInput(0).partialSig[0];
  for (const at of [2, partial[1].length - 1]) {
    const corrupt = read(pay.sellerTemplate(terms));
    const signature = partial[1].slice();
    signature[at] ^= 1;
    corrupt.updateInput(0, { partialSig: [[partial[0], signature]] });
    assert.throws(() => buy(terms, ccc.hexFrom(corrupt.toPSBT())));
  }
  const wrong = read(pay.sellerTemplate(terms));
  wrong.updateInput(0, { sequence: 1 });
  wrong.signIdx(seller.key, 0, [131]);
  assert.throws(() => buy(terms, ccc.hexFrom(wrong.toPSBT())));
  const swapped = read(pay.sellerTemplate(terms));
  swapped.updateInput(0, { sequence: 1, partialSig: [partial] });
  assert.throws(() => buy(terms, ccc.hexFrom(swapped.toPSBT())));
  const malformed = read(pay.sellerTemplate(terms));
  malformed.updateInput(0, {
    partialSig: [[secp256k1.getPublicKey(a.key), partial[1]]],
  });
  assert.throws(() => buy(terms, ccc.hexFrom(malformed.toPSBT())));
  assert.equal(parseBitcoin(terms.anchor.previousTx).outputs[0].amount, 10000n);
});
