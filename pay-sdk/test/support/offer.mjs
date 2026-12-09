import assert from "node:assert/strict";
import test from "node:test";
import { ccc } from "@ckb-ccc/core";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import * as pay from "@btc-ckb/pay";
import { publicOrder } from "./public-order.mjs";

export function walletFixture(profile, fixture) {
  const f = publicOrder(profile, fixture);
  const { p, s, source, storage, seller, buyer, session, signed, broadcast } =
    f;
  const calls = [];
  for (const w of [seller, buyer]) {
    w.signPsbt = async (psbt, options) => {
      const [i] = options.inputsToSign;
      assert.equal(options.inputsToSign.length, 1);
      assert.equal(i.publicKey, ccc.hexFrom(w.pk));
      assert.equal(options.autoFinalized, i.sighashTypes[0] === 1);
      calls.push([i.index, ...i.sighashTypes]);
      return signed(psbt, w, i.index, i.sighashTypes[0]);
    };
    w.broadcastPsbt = async (psbt) => broadcast(psbt);
  }
  const draft = {
    source,
    anchor: s.anchor,
    price: s.price,
    depth: 6,
    maxFee: 1000000n,
    storage,
    dedicated: true,
    supportsPartialSigning: true,
  };
  const create = async (changes = {}) =>
    pay.createListing(session(seller), { ...draft, ...changes }, 1000n);
  const offer = async () => {
    const point = await create();
    const quote = await pay.signListing(session(seller), point);
    return { point, quote };
  };
  return { ...f, create, offer, calls, draft };
}
export function offerTests(profile, fixture) {
  test("O-08 O-09 sign just the seller input after confirming a real CKB lock group", async () => {
    const { p, ckb, seller, session, s, offer, calls, create, state } =
      walletFixture(profile, fixture);
    const { point, quote } = await offer();
    const o = await pay.loadListing(p, ckb, point);
    assert.deepEqual(calls, [[0, 131]]);
    assert.equal(quote.blockHash, o.blockHash);
    assert.equal(quote.bitcoinGenesis, p.bitcoinGenesis);
    assert.equal(quote.ckbGenesis, p.ckbGenesis);
    assert.equal(quote.txHash, point.txHash);
    assert.equal(pay.verifiedQuote(s, quote.psbt), quote.psbt);
    assert.equal(state.spend, undefined);
    await assert.rejects(create, /reserved/);
    state.spend = parseBitcoin(s.anchor.previousTx).txid;
    await assert.rejects(() => pay.signListing(session(seller), point));
  });
  test("O-08 reject unsafe coin selection, registry, proof budget and wallet before committing", async () => {
    const { create, seller, session, source, btc, ckb, draft, p } =
      walletFixture(profile, fixture);
    for (const change of [
      { dedicated: false },
      { supportsPartialSigning: false },
      { price: 0n },
      { storage: { getItem: () => null, setItem: () => {} } },
    ])
      await assert.rejects(() => create(change));
    const x = session(seller);
    await assert.rejects(() =>
      pay.createListing(
        { ...x, walletGenesis: async () => "wrong" },
        draft,
        1000n,
      ),
    );
    await assert.rejects(() =>
      pay.createListing(
        {
          ...x,
          profile: {
            ...p,
            policy: { ...pay.policy(p), proofReserveBytes: 510000 },
          },
        },
        draft,
        1000n,
      ),
    );
    const status = btc.status;
    const height = btc.height;
    btc.height = async () => 1000;
    await assert.rejects(create, /stale SPV/);
    btc.height = height;
    btc.status = async () => null;
    await assert.rejects(create);
    btc.status = status;
    const send = btc.send;
    btc.send = async () => {
      throw Error("probe failed");
    };
    await assert.rejects(create, /probe failed/);
    btc.send = send;
    assert(await ckb.getCellLiveNoCache(source.outPoint));
  });
  test("O-09 do not publish if the account, order or coin changes during signing", async () => {
    const { create, session, ckb, buyer, seller, state, calls } = walletFixture(
      profile,
      fixture,
    );
    const point = await create();
    await assert.rejects(() => pay.signListing(session(buyer), point));
    const tip = ckb.getTipHeader;
    ckb.getTipHeader = async () => ({ ...(await tip()), number: 122n });
    await assert.rejects(() => pay.signListing(session(seller), point));
    ckb.getTipHeader = tip;
    assert.equal(calls.length, 0);
    const original = seller.signPsbt;
    seller.signPsbt = async () => {
      throw Error("unsupported flag");
    };
    await assert.rejects(
      () => pay.signListing(session(seller), point),
      /unsupported flag/,
    );
    seller.signPsbt = original;
    const sign = seller.signPsbt;
    seller.signPsbt = async (...args) => {
      const result = await sign(...args);
      state.spend = "aa".repeat(32);
      return result;
    };
    await assert.rejects(() => pay.signListing(session(seller), point));
    assert.equal(calls.length, 1);
  });
}
