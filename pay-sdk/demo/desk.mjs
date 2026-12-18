import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
export const methods = ["B1", "B2", "B3", "B4"];
export function offers(s, asset, method) {
  assert.ok(methods.includes(method));
  const i = s.inventory.findIndex((a) => a.id === asset);
  if (
    i < 0 ||
    s.inventory[i].unavailable ||
    s.orders.some((o) => o.asset === asset)
  )
    return [];
  return ["payer", "payer2"].flatMap((buyer, n) => {
    const k = s.orders.filter((o) => o.buyer === buyer).length;
    if (
      k >= 4 ||
      s.orders.length >= 8 ||
      (method === "B4" && s.orders.filter((o) => o.method === "B4").length >= 2)
    )
      return [];
    const price =
      (method === "B2" ? 1000 : 600) + ((i * 3 + n * 7 + s.round * 2) % 6) * 10;
    return [
      {
        id: [s.round, asset, method, buyer, k].join("-"),
        buyer,
        price,
        vout: k * 2 + n,
      },
    ];
  });
}
export function reserve(s, { asset, method, bid }) {
  const q = offers(s, asset, method).find((o) => o.id === bid);
  assert.ok(q, "unavailable offer");
  const o = {
    number: s.orders.length + 1,
    asset,
    method,
    buyer: q.buyer,
    price: q.price,
    vout: q.vout,
    status: "queued",
    at: Date.now(),
    txs: {},
  };
  if (method === "B4")
    o.anchor = 8 + s.orders.filter((o) => o.method === "B4").length;
  s.orders.push(o);
  return o;
}
export function canMint(s) {
  return (
    (s.liquid ?? 0) > 1100 &&
    s.mints.length < 6 &&
    !s.mints.some((m) => !m.confirmed)
  );
}
export function authorize(h, token) {
  return (
    !!token &&
    h.host === "127.0.0.1:4193" &&
    h.origin === "http://127.0.0.1:4193" &&
    h["content-type"] === "application/json" &&
    h["x-pay-session"] === token
  );
}
export function verifyPayment(inputs, outputs, price, maxFee, owned = true) {
  const fee =
    inputs.reduce((a, b) => a + b, 0n) - outputs.reduce((a, b) => a + b, 0n);
  assert.ok(
    owned && outputs[0] === BigInt(price) && fee > 0n && fee <= BigInt(maxFee),
    "payment outside demo budget",
  );
}
export function art(i) {
  const x = randomInt(41, 202),
    y = randomInt(45, 112),
    r = randomInt(22, 40),
    a = randomInt(39, 115),
    b = randomInt(141, 207);
  const hue = randomInt(360);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path fill="hsl(' +
    hue +
    ',53%,55%)" d="M0 0h240v240H0z"/><circle fill="#fff1b6" cx="' +
    x +
    '" cy="' +
    y +
    '" r="' +
    r +
    '"/><path fill="#263451" d="M0 154 ' +
    a +
    " 74 142 146 " +
    b +
    ' 98 240 158V240H0Z"/><path fill="#111c34" d="M0 191 91 136 181 176 240 141V240H0Z"/><text fill="#ffeec9" x="16" y="217" font-family="monospace" font-size="16">RIDGE / ' +
    String(i).padStart(2, "0") +
    "</text></svg>"
  );
}
export function publicState(s) {
  return {
    round: s.round,
    network: "Testnet3",
    height: s.height,
    ckbHeight: s.ckbHeight,
    at: s.at,
    seller: { ckb: s.seller.ckb, bitcoin: s.seller.bitcoin },
    liquid: s.liquid,
    canMint: canMint(s),
    mintPending: s.mints.some((m) => !m.confirmed),
    mintError: s.mints.some((m) => m.error),
    minting: s.mints.find((m) => !m.confirmed)?.txs?.mint,
    inventory: s.inventory
      .filter((a) => !a.unavailable || s.orders.some((o) => o.asset === a.id))
      .map(({ id, name, img, capacityCkb, hash, index }) => ({
        id,
        name,
        img,
        capacityCkb,
        hash,
        index,
        offers: Object.fromEntries(methods.map((m) => [m, offers(s, id, m)])),
      })),
    orders: s.orders.map(
      ({
        number,
        asset,
        method,
        buyer,
        price,
        status,
        at,
        txs,
        depth,
        ckbDepth,
        notice,
      }) => ({
        number,
        asset,
        method,
        buyer,
        price,
        status,
        at,
        txs,
        depth,
        ckbDepth,
        notice,
      }),
    ),
  };
}

// The proof client must cover payment height + depth. A swap counts the funding block itself.
export function observedDepth(tip, height, stage) {
  return height === null
    ? 0
    : Math.max(0, tip - height + (stage === "pay" ? 0 : 1));
}
