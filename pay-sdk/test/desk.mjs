import { test } from "node:test";
import assert from "node:assert/strict";
import {
  offers,
  reserve,
  canMint,
  publicState,
  authorize,
  verifyPayment,
  art,
} from "../demo/desk.mjs";
const inventory = [{ id: "a" }, { id: "b" }];
const setup = () => ({
  inventory,
  orders: [],
  round: 1,
  liquid: 7000,
  mints: [],
  privateValue: "private",
  journal: { key: "secret" },
  seller: { bitcoin: "tb1q", ckb: "ckt1" },
});
test("D-01 D-54 A-01 H-19 merchant chooses one asset, bounded local buyer and route", () => {
  for (const method of ["B1", "B2", "B3", "B4"]) {
    const s = setup(),
      bid = offers(s, "a", method)[0];
    const o = reserve(s, { asset: "a", method, bid: bid.id });
    assert.ok(o.price >= 600 && o.price < 1200);
    assert.throws(() => reserve(s, { asset: "a", method, bid: bid.id }));
    assert.equal(offers(s, "a", method).length, 0);
    assert.equal(offers(s, "b", method).length, 2);
    assert.throws(() => reserve(s, { asset: "b", method, bid: "external" }));
    assert.throws(() => reserve(s, { asset: "c", method, bid: "external" }));
    assert.throws(() => reserve(s, { asset: "b", method: "B0", bid: bid.id }));
    assert.ok(!JSON.stringify(publicState(s)).includes("secret"));
    assert.ok(!JSON.stringify(publicState(s)).includes("private"));
  }
});
test("D-01 stop at the fixed demo budget, before signing", () => {
  const s = setup();
  assert.ok(canMint(s));
  s.liquid = 999;
  assert.equal(canMint(s), false);
  s.liquid = 7000;
  s.mints = [{ confirmed: false }];
  assert.equal(canMint(s), false);
  s.mints = Array(6).fill({ confirmed: true });
  assert.equal(canMint(s), false);
  s.orders = Array(8).fill({ asset: "x" });
  assert.throws(() =>
    reserve(s, { asset: "a", method: "B1", bid: offers(s, "a", "B1")[0]?.id }),
  );
  assert.throws(() => verifyPayment([2000n], [600n], 600, 400));
  assert.throws(() => verifyPayment([2000n], [1200n, 600n], 600, 400));
  assert.throws(() => verifyPayment([2000n], [600n, 1200n], 600, 400, false));
  verifyPayment([2000n], [600n, 1200n], 600, 400, true);
});
test("D-01 loopback actions require same origin, random session and JSON", () => {
  const h = {
    host: "127.0.0.1:4193",
    origin: "http://127.0.0.1:4193",
    "content-type": "application/json",
    "x-pay-session": "token",
  };
  assert.ok(authorize(h, "token"));
  for (const [k, v] of Object.entries(h))
    assert.ok(!authorize({ ...h, [k]: v + "." }, "token"));
  assert.ok(!authorize(h, undefined));
  assert.notEqual(art(1), art(2));
});
test("A-01 never reserve an extra anchor or pay the same bid twice", () => {
  const s = setup();
  s.inventory = [...s.inventory, { id: "c" }, { id: "d", unavailable: true }];
  const q = offers(s, "a", "B4")[0];
  const first = reserve(s, { method: "B4", asset: "a", bid: q.id });
  const second = reserve(s, {
    method: "B4",
    asset: "b",
    bid: offers(s, "b", "B4")[0].id,
  });
  assert.deepEqual([first.anchor, second.anchor], [8, 9]);
  assert.notEqual(first.vout, second.vout);
  assert.deepEqual(offers(s, "c", "B4"), []);
  assert.deepEqual(offers(s, "d", "B1"), []);
  assert.throws(() => reserve(s, { method: "B4", asset: "a", bid: q.id }));
});

test("D-01 A-01 count successor blocks for SPV and confirmations for swaps", async () => {
  const { observedDepth } = await import("../demo/desk.mjs");
  assert.equal(observedDepth(418, 413, "pay"), 5);
  assert.equal(observedDepth(419, 413, "pay"), 6);
  assert.equal(observedDepth(413, 413, "fund"), 1);
  assert.equal(observedDepth(413, 413, "receipt"), 1);
  assert.equal(observedDepth(412, 413, "pay"), 0);
  assert.equal(observedDepth(419, null, "pay"), 0);
});
