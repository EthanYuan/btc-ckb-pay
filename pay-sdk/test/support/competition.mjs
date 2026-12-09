import test from "node:test";
import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import * as pay from "@btc-ckb/pay";
import { walletFixture } from "./offer.mjs";

export function competitionTests(profile, fixture) {
  for (const winner of ["first", "second", "seller"])
    test(
      "O-12 O-14 one listing, three conflicting spends, confirmed " + winner,
      async () => {
        const f = walletFixture(profile, fixture);
        const {
          p,
          s,
          ckb,
          btc,
          seller,
          buyer,
          offer,
          funds,
          state,
          signed,
          broadcast,
        } = f;
        const { point, quote } = await offer();
        const order = await pay.loadListing(p, ckb, point);
        const second = fixture();
        const other = second.funds[0];
        state.raw.set(parseBitcoin(other.previousTx).txid, other.previousTx);
        const purchase = (owner, coin) =>
          signed(
            pay.purchaseTemplate(
              s,
              order.ref,
              quote.psbt,
              coin,
              owner.lock,
              500n,
            ),
            owner,
            1,
            1,
          );
        const spends = {
          first: purchase(buyer, funds[0]),
          second: purchase(second.buyer, other),
          seller: signed(pay.cancellationTemplate(s, 500n), seller, 0, 1),
        };
        const owners = { first: buyer, second: second.buyer, seller };
        const progress = () => pay.listingProgress(p, ckb, btc, point);
        const settle = () =>
          pay.prepareListingSettlement(p, ckb, btc, point, 10000n);
        state.height = null;
        const ids = [];
        for (const pending of Object.values(spends)) {
          broadcast(pending);
          ids.push(state.spend);
          const now = await progress();
          assert.equal(now.status, "pending");
          assert.equal(now.txid, state.spend);
          await assert.rejects(settle);
        }
        assert.equal(new Set(ids).size, 3);
        const [a, b, c] = ids.map((id) => parseBitcoin(state.raw.get(id)));
        assert.deepEqual(a.inputs[0], b.inputs[0]);
        assert.equal(b.inputs[0].txid, c.inputs[0].txid);
        assert.equal(b.inputs[0].vout, c.inputs[0].vout);
        assert.notEqual(a.outputs[2].script, b.outputs[2].script);
        broadcast(spends[winner]);
        state.height = 894;
        const actual = state.spend;
        const built = await settle();
        assert(built.outputs[0].lock.eq(owners[winner].lock));
        const w = pay.listingWitness.decode(
          ccc.bytesFrom(built.getWitnessArgs(0).lock).slice(4),
        );
        assert.equal(parseBitcoin(w.payment.btcTx).txid, actual);
        await pay.submit(ckb, built);
        // A lagging Bitcoin index must not override the committed CKB receipt.
        state.spend = ids.find((id) => id !== actual);
        const receipt = await progress();
        assert.equal(receipt.txid, actual);
        assert(receipt.recipient.eq(owners[winner].lock));
        assert.equal(
          receipt.status,
          winner === "seller" ? "returned" : "delivered",
        );
        await assert.rejects(settle);
      },
    );
}
