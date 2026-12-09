import test from "node:test";
import assert from "node:assert/strict";
import * as pay from "@btc-ckb/pay";
import { ccc } from "@ckb-ccc/core";
import { publicOrder } from "./public-order.mjs";

export function settlementTests(profile, fixture) {
  for (const cancel of [false, true])
    test(
      "O-02 O-07 O-10 O-14 recover a confirmed " +
        (cancel ? "cancellation" : "purchase") +
        " without the quote",
      async () => {
        const {
          p,
          s,
          ckb,
          btc,
          buyer,
          funds,
          source,
          seller,
          state,
          signed,
          broadcast,
          lock,
        } = publicOrder(profile, fixture);
        const { point, order, quote } = await lock();
        const ref = { outPoint: point, blockHash: order.blockHash };
        const read = () => pay.listingProgress(p, ckb, btc, point);
        const build = () =>
          pay.prepareListingSettlement(p, ckb, btc, point, 10000n);
        assert.equal((await read()).status, "available");
        assert.equal(order.terms.price, 200000n);
        assert.equal(order.terms.amount, 10000n);
        assert.equal(order.confirmations, 24);
        assert.equal(order.live, true);
        assert.equal(order.cell.outputData, source.outputData);
        assert(order.cell.cellOutput.type.eq(source.cellOutput.type));
        assert.equal(
          order.cell.cellOutput.lock.args.slice(0, 10),
          "0x50554231",
        );
        await assert.rejects(() => pay.loadOrder(p, ckb, point));
        await assert.rejects(() => pay.loadListing(profile, ckb, point));
        await assert.rejects(() =>
          pay.loadListing({ ...p, previous: [p.deployment] }, ckb, point),
        );
        const old = { ...p, deployment: null, previous: [p.deployment] };
        assert.equal(
          (await pay.loadListing(old, ckb, point)).terms.price,
          200000n,
        );
        await assert.rejects(build);
        const fill = signed(
          pay.purchaseTemplate(s, ref, quote, funds[0], buyer.lock, 500n),
          buyer,
          1,
          1,
        );
        const revoke = signed(pay.cancellationTemplate(s, 500n), seller, 0, 1);
        state.height = null;
        broadcast(cancel ? fill : revoke);
        assert.equal((await read()).status, "pending");
        await assert.rejects(build);
        const first = state.spend;
        broadcast(cancel ? revoke : fill);
        assert.notEqual(state.spend, first);
        state.height = 898;
        assert.equal((await read()).status, "confirming");
        await assert.rejects(build);
        state.height = 894;
        const resolved = await read();
        assert.equal(resolved.status, "ready");
        assert.equal(resolved.txid, state.spend);
        const backup = btc.send;
        btc.send = async () => {
          throw Error("offline");
        };
        await assert.rejects(build, /offline/);
        btc.send = backup;
        await assert.rejects(() =>
          pay.prepareListingSettlement(p, ckb, btc, point, 1000001n),
        );
        await assert.rejects(() =>
          pay.prepareListingSettlement(
            { ...p, network: "Mainnet" },
            ckb,
            btc,
            point,
            1n,
          ),
        );
        const estimate = ckb.estimateCycles;
        ckb.estimateCycles = async () => {
          state.height = null;
          return 1n;
        };
        await assert.rejects(build, /changed during proof/);
        state.height = 894;
        ckb.estimateCycles = estimate;
        const tx = await build(),
          target = cancel ? seller.lock : buyer.lock;
        assert.equal(tx.headerDeps[0], order.blockHash);
        assert.equal(tx.getWitnessArgs(0).lock.slice(0, 10), "0x02000000");
        assert(tx.outputs[0].lock.eq(target));
        assert(tx.outputs[0].type.eq(order.cell.cellOutput.type));
        assert.equal(tx.outputsData[0], source.outputData);
        const wrong = tx.clone();
        wrong.outputs[0].lock = cancel ? buyer.lock : seller.lock;
        assert.throws(() => pay.listingReceipt(order, wrong));
        const altered = tx.clone();
        altered.outputsData[0] = "0x00";
        assert.throws(() => pay.listingReceipt(order, altered));
        const short = tx.clone();
        short.outputs[0].capacity -= 1000001n;
        assert.throws(() => pay.listingReceipt(order, short));
        const ckbTxHash = await pay.submit(ckb, tx);
        const receipt = await read();
        assert.equal(receipt.status, cancel ? "returned" : "delivered");
        assert.equal(receipt.txid, state.spend);
        assert.equal(receipt.ckbTxHash, ckbTxHash);
        await assert.rejects(build);
        ckb.findTransactionsByLock = async function* () {};
        assert.equal((await read()).status, "indexing");
      },
    );
  test("O-01 O-07 O-08 O-13 reject incompatible locks, assets and unsafe listing terms", async () => {
    const { p, s, source, ckb, btc, lock } = publicOrder(profile, fixture);
    for (const [config, asset, sale, depth, maxFee] of [
      [profile, source, s, 6, 1000n],
      [{ ...p, deployment: null }, source, s, 6, 1000n],
      [{ ...p, network: "Mainnet" }, source, s, 6, 1000n],
      [p, source, s, 0, 1000n],
      [p, source, s, 5, 1000n],
      [p, source, s, 6, 100000001n],
      [p, source, s, 6, -1n],
      [
        p,
        source,
        { ...s, seller: ccc.Script.from({ ...s.seller, args: "0x" }) },
        6,
        1000n,
      ],
      [p, ccc.Cell.from({ ...source, outputData: "0x" }), s, 6, 1000n],
    ])
      assert.throws(() => pay.lockListing(config, asset, sale, depth, maxFee));
    const { point } = await lock();
    btc.raw = async () => {
      throw Error("missing anchor");
    };
    await assert.rejects(
      () => pay.listingProgress(p, ckb, btc, point),
      /missing anchor/,
    );
  });
}
