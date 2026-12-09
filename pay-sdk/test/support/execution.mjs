import test from "node:test";
import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import { Transaction } from "@scure/btc-signer";
import * as pay from "@btc-ckb/pay";
import { walletFixture } from "./offer.mjs";

async function setup(profile, fixture, cancel = false) {
  const f = walletFixture(profile, fixture);
  const { p, s, source, seller, buyer, session, funds, storage } = f;
  const { point, quote } = await f.offer();
  const expected = {
    price: s.price,
    sellerHash: seller.lock.hash(),
    sporeId: source.cellOutput.type.args,
    dataHash: ccc.hashCkb(source.outputData),
  };
  const op = cancel
    ? { kind: "cancel", point, fee: 500n, storage }
    : {
        kind: "purchase",
        point,
        fee: 500n,
        storage,
        expected,
        quote: JSON.parse(JSON.stringify(quote)),
        funding: funds[0],
      };
  const x = session(cancel ? seller : buyer);
  const review = () => pay.reviewListing(x, op);
  const send = async (id) =>
    pay.executeListing(x, op, id ?? (await review()).reviewId);
  return { ...f, op, x, review, send, point };
}
export function executionTests(p, fixture) {
  for (const cancel of [true, false])
    test(
      "O-09 O-10 O-12 use one wallet input, persist and settle a " +
        (cancel ? "cancel" : "purchase"),
      async () => {
        const { op, x, review, send, point, ckb, btc, state, calls, storage } =
          await setup(p, fixture, cancel);
        const preview = await review();
        assert.equal(preview.debit, cancel ? 500n : 200500n);
        assert.equal(preview.returned, cancel ? 9500n : 29500n);
        assert(preview.recipient.eq(x.signer.lock));
        await assert.rejects(() => send("0x00"));
        const result = await send(preview.reviewId);
        assert.deepEqual(calls, [
          [0, 131],
          [cancel ? 0 : 1, 1],
        ]);
        assert.equal(result.txid, state.spend);
        assert.equal(result.raw, state.raw.get(result.txid));
        assert.equal(
          pay.savedListing(x.profile, point, storage).txid,
          state.spend,
        );
        const tx = await pay.prepareListingSettlement(
          x.profile,
          ckb,
          btc,
          point,
          10000n,
        );
        await pay.submit(ckb, tx);
        const restored = await pay.listingProgress(x.profile, ckb, btc, point);
        assert.equal(restored.status, cancel ? "returned" : "delivered");
        assert.equal(restored.txid, result.txid);
        assert.equal(op.kind, cancel ? "cancel" : "purchase");
      },
    );
  test("O-09 require the agreed seller, net price, Spore, content, network and creation block", async () => {
    const { x, op, review, send, calls } = await setup(p, fixture);
    for (const key of ["sellerHash", "price", "sporeId", "dataHash"]) {
      await assert.rejects(() =>
        pay.reviewListing(x, {
          ...op,
          expected: { ...op.expected, [key]: key === "price" ? 1n : "0x00" },
        }),
      );
    }
    for (const key of [
      "ckbGenesis",
      "bitcoinGenesis",
      "txHash",
      "index",
      "blockHash",
      "psbt",
    ]) {
      await assert.rejects(() =>
        pay.reviewListing(x, { ...op, quote: { ...op.quote, [key]: "0x02" } }),
      );
    }
    const preview = await review();
    op.fee += 1n;
    await assert.rejects(() => send(preview.reviewId));
    assert.deepEqual(calls, [[0, 131]]);
  });
  test("O-09 reject wallet edits, including a replaced seller witness", async () => {
    const { op, buyer, state, send } = await setup(p, fixture);
    const original = buyer.signPsbt;
    buyer.signPsbt = async () => op.quote.psbt;
    await assert.rejects(() => send());
    buyer.signPsbt = async (...args) => {
      const psbt = await original(...args);
      const tx = Transaction.fromPSBT(ccc.bytesFrom(psbt), {
        allowUnknownOutputs: true,
      });
      const witness = tx.getInput(0).finalScriptWitness;
      witness[0][3] ^= 1;
      tx.updateInput(0, { finalScriptWitness: witness }, true);
      return ccc.hexFrom(tx.toPSBT());
    };
    await assert.rejects(() => send(), /seller witness/);
    assert.equal(state.spend, undefined);
  });
  test("O-14 reconcile a lost reply even if the Bitcoin index has not seen the spend", async () => {
    const { send, point, x, buyer, state, storage, calls } = await setup(
      p,
      fixture,
    );
    buyer.broadcastPsbt = async () => {
      throw Error("lost reply");
    };
    await assert.rejects(() => send(), /lost reply/);
    const record = pay.savedListing(x.profile, point, storage);
    assert.equal(parseBitcoin(record.raw).txid, record.txid);
    assert.equal(state.spend, undefined);
    await assert.rejects(() => send(), /reconcile/);
    assert.equal(calls.length, 2);
  });
  test("O-09 O-14 stop on missing storage, a spent coin or a network change while signing", async () => {
    const { op, send, buyer, state, x } = await setup(p, fixture);
    const store = op.storage;
    op.storage = { getItem: () => null, setItem: () => {} };
    await assert.rejects(() => send(), /readback/);
    op.storage = store;
    const original = buyer.signPsbt;
    buyer.signPsbt = async (...args) => {
      const raw = await original(...args);
      x.walletGenesis = async () => "wrong";
      return raw;
    };
    await assert.rejects(() => send(), /network/);
    x.walletGenesis = async () => p.bitcoinGenesis;
    buyer.signPsbt = async (...args) => {
      const raw = await original(...args);
      state.spend = "ff".repeat(32);
      state.height = null;
      return raw;
    };
    await assert.rejects(() => send(), /spent/);
    assert.equal(state.spend, "ff".repeat(32));
  });
}
