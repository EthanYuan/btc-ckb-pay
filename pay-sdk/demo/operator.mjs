import { ccc } from "@ckb-ccc/core";
import * as pay from "../dist/index.js";
import { p2wpkh, TEST_NETWORK, Transaction } from "@scure/btc-signer";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import {
  unpackToRawSporeData,
  packRawSporeData,
  assembleCreateSporeAction,
  prepareSporeTransaction,
} from "@ckb-ccc/spore/advanced";
import { getSporeScriptInfo } from "@ckb-ccc/spore";
import fs from "node:fs";
import assert from "node:assert/strict";
import {
  art,
  verifyPayment,
  observedDepth,
  reserve,
  offers,
  publicState,
  canMint,
} from "./desk.mjs";

assert.ok(
  process.env.PAY_HOME?.startsWith("/") &&
    fs.lstatSync(process.env.PAY_HOME).isDirectory() &&
    (fs.statSync(process.env.PAY_HOME).mode & 0o077) === 0,
  "private demo directory required",
);
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const save = (f, v) => {
  fs.writeFileSync(
    f + ".tmp",
    JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x)),
    { mode: 0o600, flush: true },
  );
  fs.renameSync(f + ".tmp", f);
};
const p = pay.connectProfile(read("testnet.json"), read("nodes.json"));
assert.equal(p.network, "Testnet3");
const c = pay.networkClient(p),
  btc = new pay.Esplora(p),
  d = p.deployment;
const roles = read("actors.json"),
  coins = read("split.json");
const stateFile = process.env.PAY_HOME + "/merchant.json";
const s = fs.existsSync(stateFile)
  ? read(stateFile)
  : {
      round: 1,
      inventory: [],
      orders: [],
      mints: [],
      journal: {},
      seller: roles.seller,
    };
const flush = () => save(stateFile, s);
const storage = {
  getItem: (k) => s.journal[k] ?? null,
  setItem: (k, v) => {
    s.journal[k] = v;
    flush();
  },
  removeItem: (k) => {
    delete s.journal[k];
    flush();
  },
};
const options = { allowUnknownOutputs: true };
const key = (role) => {
  assert.ok(["payer", "payer2", "seller"].includes(role));
  const path = process.env.PAY_HOME + "/" + role + ".key";
  assert.ok(
    fs.lstatSync(path).isFile() && (fs.statSync(path).mode & 0o077) === 0,
  );
  return fs.readFileSync(path);
};
const actors = {};
class Local extends ccc.SignerBtc {
  #key;
  constructor(role) {
    super(c);
    this.role = role;
    this.#key = key(role);
    this.pk = secp256k1.getPublicKey(this.#key);
    this.payee = p2wpkh(this.pk, TEST_NETWORK);
    assert.equal(this.payee.address, roles[role].bitcoin);
  }
  async getBtcAccount() {
    return this.payee.address;
  }
  async getBtcPublicKey() {
    return this.pk;
  }
  async isConnected() {
    return true;
  }
  async signMessageRaw(message) {
    const sig = secp256k1.sign(ccc.messageHashBtcEcdsa(message), this.#key, {
      prehash: false,
      format: "recovered",
    });
    sig[0] += 31;
    return Buffer.from(sig).toString("base64");
  }
  async signPsbt(raw) {
    const tx = Transaction.fromPSBT(ccc.bytesFrom(raw), options);
    if (this.role === "seller") {
      tx.sign(this.#key, [0x83]);
    } else {
      tx.sign(this.#key);
      tx.finalize();
    }
    return ccc.hexFrom(tx.toPSBT());
  }
  async broadcastPsbt(raw) {
    return (
      "0x" +
      (await postBtc(
        this.order,
        "pay",
        Transaction.fromPSBT(ccc.bytesFrom(raw), options),
      ))
    );
  }
}
const unit = 100000000n;
const point = (o) => ({ txHash: o.txs.lock, index: 0 });
const session = (who) => ({
  profile: p,
  btc,
  signer: actors[who],
  walletGenesis: async () => p.bitcoinGenesis,
});
const live = async (a) => {
  const cell = await c.getCellLiveNoCache(
    { txHash: a.hash, index: a.index },
    true,
    true,
  );
  assert.ok(
    cell?.cellOutput?.lock.eq(actors.seller.lock) &&
      cell.cellOutput.type?.args === a.id &&
      ccc.hashCkb(cell.outputData) === a.dataHash &&
      pay.goodSpore(cell.cellOutput.type, cell.outputData, d.spore),
    "inventory mismatch",
  );
  return cell;
};
function toItem(item, hash, data) {
  const unpacked = unpackToRawSporeData(data);
  assert.equal(unpacked.contentType, "image/svg+xml");
  const img = Buffer.from(ccc.bytesFrom(unpacked.content)).toString("base64");
  return { ...item, hash, img };
}
async function init() {
  await pay.networks(p, c, btc);
  for (const role of ["seller", "payer", "payer2"]) {
    const w = new Local(role);
    w.lock = (await w.getRecommendedAddressObj()).script;
    assert.equal(w.lock.hash(), roles[role].lockHash);
    actors[role] = w;
  }
  if (!s.inventory.length) {
    const mint = read("spores.json"),
      tx = await c.getTransactionNoCache(mint.hash);
    assert.equal(tx.status, "committed");
    assert.equal(tx.transaction.hash(), mint.hash);
    s.inventory = mint.items.map((a) => {
      const o = tx.transaction.outputs[a.index],
        data = tx.transaction.outputsData[a.index];
      assert.ok(
        o.lock.eq(actors.seller.lock) &&
          o.type.args === a.id &&
          ccc.hashCkb(data) === a.dataHash,
      );
      return toItem(a, mint.hash, data);
    });
    flush();
  }
  assert.equal(s.seller.bitcoin, actors.seller.payee.address);
  await refresh();
}
async function refresh() {
  const [tip, height] = await Promise.all([c.getTipHeader(), btc.height()]);
  s.ckbHeight = Number(tip.number);
  s.height = height;
  s.at = Date.now();
  flush();
}
async function send(o, label, tx) {
  assert.ok(!o.txs[label]);
  const fee = await tx.getFee(c);
  assert.ok(fee > 0n && fee <= 1000000n, "unexpected capacity fee");
  await c.estimateCycles(tx);
  o.txs[label] = tx.hash();
  o.status = label;
  flush();
  assert.equal(await pay.submit(c, tx), tx.hash());
  console.log(label, tx.hash());
}
async function postBtc(o, label, tx) {
  assert.ok(!o.txs[label]);
  const raw = tx.extract();
  assert.ok(tx.fee > 0n && tx.fee <= 400n);
  if (label === "pay") {
    const listing = o.method === "B4",
      coin = Transaction.fromRaw(ccc.bytesFrom(await btc.raw(coins.txid)));
    const payment = tx.getOutput(0),
      change = tx.getOutput(1),
      anchor = listing ? coin.getOutput(o.anchor).amount : 0n;
    assert.equal(tx.inputsLength, listing ? 2 : 1);
    assert.equal(tx.outputsLength, 3);
    assert.equal(tx.getOutput(2).amount, 0n);
    assert.deepEqual(payment.script, actors.seller.payee.script);
    assert.deepEqual(change.script, actors[o.buyer].payee.script);
    assert.ok(change.amount >= 546n);
    verifyPayment(
      [coin.getOutput(o.vout).amount, anchor],
      [payment.amount, change.amount],
      o.price + Number(anchor),
      400,
    );
  }
  o.txs[label] = tx.id;
  o.status = label;
  flush();
  const r = await fetch(p.bitcoinApi + "/tx", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: Buffer.from(raw).toString("hex"),
    signal: AbortSignal.timeout(30000),
  });
  assert.ok(r.ok, "broadcast status " + r.status);
  assert.equal((await r.text()).trim(), tx.id);
  console.log(label, tx.id);
  return tx.id;
}
const funding = async (vout) => ({
  previousTx: await btc.raw(coins.txid),
  vout,
});
async function direct(o, source) {
  const seller = actors.seller,
    buyer = actors[o.buyer],
    amount = BigInt(o.price),
    mode = o.method === "B3" ? 1 : 0;
  const recipient = buyer.lock;
  const quote = {
    kind: "spore",
    seller: seller.lock,
    amount,
    buyer: recipient,
    payerPkh: roles[o.buyer].pkh,
    type: source.cellOutput.type,
    data: source.outputData,
  };
  if (!o.txs.lock) {
    const tip = await c.getTipHeader();
    const terms = {
      version: 0,
      mode,
      spvTypeHash: d.spv.typeHash,
      payerPkh: quote.payerPkh,
      payeeScript: roles.seller.scriptPubKey,
      amount,
      deadline: (await btc.height()) + 144,
      depth: 6,
      wait: 3600n,
      stall: 259200n,
      fallback: pay.ABS | (tip.timestamp / 1000n + 2592000n),
      maxFee: 1000000n,
      recipient: mode ? undefined : recipient,
      refund: seller.lock,
    };
    const draft = {
      terms,
      capacity: source.cellOutput.capacity + 1000000n,
      type: quote.type,
      data: quote.data,
    };
    const tx = await pay.prepareOrder(
      session("seller"),
      draft,
      quote,
      source,
      1000n,
    );
    assert.ok(
      tx.outputs[0].lock.args === pay.encodeOrder(terms) &&
        tx.outputs[0].capacity === draft.capacity &&
        tx.outputs.slice(1).every((x) => x.lock.eq(seller.lock) && !x.type),
    );
    return send(o, "lock", tx);
  }
  if (!o.txs.pay) {
    if (!(await ready(o.txs.lock, 24))) return;
    buyer.order = o;
    const request = {
      ...session(o.buyer),
      quote,
      point: point(o),
      funds: [await funding(o.vout)],
      fee: 300n,
      storage,
      confirmed: true,
    };
    return pay.pay(request);
  }
  if (!o.txs.delivery && (await confirmations(o, "pay", 6))) {
    const tx = await pay.prepareDelivery(
      p,
      c,
      btc,
      point(o),
      o.txs.pay,
      50000n,
      mode ? recipient : undefined,
    );
    return send(o, "delivery", tx);
  }
}
async function ready(hash, count = 1) {
  const r = await c.getTransactionNoCache(hash);
  assert.ok(r?.status !== "rejected", "rejected transaction");
  return (
    r?.status === "committed" &&
    Number(r.blockNumber) + count - 1 <= s.ckbHeight
  );
}
async function confirmations(o, label, count) {
  const height = await btc.status(o.txs[label]);
  o.depth = observedDepth(s.height, height, label);
  flush();
  return o.depth >= count;
}
async function step(o) {
  const a = s.inventory.find((i) => i.id === o.asset);
  if (o.txs.delivery && o.method !== "B2") {
    if (await ready(o.txs.delivery)) {
      const cell = await c.getCellLiveNoCache(
        { txHash: o.txs.delivery, index: 0 },
        true,
        true,
      );
      assert.ok(
        cell?.cellOutput.lock.eq(actors[o.buyer].lock) &&
          cell.cellOutput.type?.args === a.id &&
          ccc.hashCkb(cell.outputData) === a.dataHash,
      );
      o.status = "done";
    }
    return;
  }
  const source = o.txs.lock
    ? (await c.getTransactionNoCache(a.hash)).transaction.getOutput(a.index)
    : await live(a);
  assert.ok(
    source &&
      source.cellOutput.type?.args === a.id &&
      ccc.hashCkb(source.outputData) === a.dataHash,
  );
  if (o.method === "B1" || o.method === "B3") return direct(o, source);
  if (o.method === "B2") return swap(o, source);
  if (o.method === "B4") return listing(o, source);
  throw Error("unknown method");
}
async function swap(o, source) {
  const cfg = { ...p, spore: d.spore, htlc: d.htlc },
    wallet = actors[o.buyer];
  const now = () => Math.floor(Date.now() / 1000);
  if (!o.digest) {
    const b = pay.party("buyer"),
      a = pay.party("seller");
    const deal = pay.agree(cfg, {
      start: now(),
      source,
      buyer: wallet.lock,
      amount: BigInt(o.price),
      depth: 3,
      maxFee: 1000000n,
      buyerKey: b.publicKey,
      sellerKey: a.publicKey,
      hash: b.hash,
    });
    const digest = pay.agreementHash(deal);
    for (const party of [b, a]) {
      const bundle = pay.newBundle(cfg, deal, party);
      const backup =
        process.env.PAY_HOME + "/" + digest + "-" + bundle.role + ".json";
      save(backup, bundle);
      pay.verifyBackup(
        cfg,
        bundle,
        fs.readFileSync(backup, "utf8"),
        digest,
        storage,
      );
    }
    o.digest = digest;
    flush();
  }
  const buyer = pay.loadBundle(cfg, o.digest, "buyer", storage),
    seller = pay.loadBundle(cfg, o.digest, "seller", storage);
  if (!o.txs.fund) {
    assert.ok(now() < buyer.deal.lockBy);
    const request = pay.fundingRequest(cfg, buyer, o.digest);
    const coin = await funding(o.vout);
    await btc.verifyCoins([coin]);
    const input = Transaction.fromRaw(ccc.bytesFrom(coin.previousTx)).getOutput(
      o.vout,
    );
    assert.deepEqual(input.script, wallet.payee.script);
    const tx = new Transaction(options);
    tx.addInput({ txid: coins.txid, index: o.vout, witnessUtxo: input });
    tx.addOutput({
      script: ccc.bytesFrom(request.script),
      amount: request.amount,
    });
    const change = input.amount - request.amount - 200n;
    assert.ok(change >= 546n);
    tx.addOutput({ script: wallet.payee.script, amount: change });
    verifyPayment([input.amount], [request.amount, change], o.price, 250);
    tx.sign(key(o.buyer));
    tx.finalize();
    return postBtc(o, "fund", tx);
  }
  if (o.txs.receipt) {
    if (
      (await confirmations(o, "receipt", 1)) &&
      (await ready(o.txs.delivery))
    ) {
      o.status = "done";
    }
    return;
  }
  if (!(await confirmations(o, "fund", buyer.deal.depth))) return;
  const f = {
    raw: await btc.raw(o.txs.fund),
    vout: 0,
    confirmations: o.depth,
    live: !(await btc.outspend(o.txs.fund, 0)),
  };
  pay.fundingPoint(buyer.deal, f);
  assert.ok(f.live);
  const tip = await c.getTipHeader();
  const [bitcoinMedian, ckbMedian] = await Promise.all([
    btc.median(),
    pay.ckbMedian(c, tip.number + 1n),
  ]);
  const clock = {
    local: now(),
    tip: Number(tip.timestamp / 1000n),
    bitcoinMedian,
    ckbMedian,
  };
  if (!o.txs.lock) {
    const tx = pay.sporeDeposit(cfg, seller, source, f, clock);
    return send(o, "lock", await pay.fundAndSign(tx, actors.seller, 1000n));
  }
  if (!o.txs.delivery) {
    if (!(await ready(o.txs.lock, 24))) return;
    const cell = await c.getCellLiveNoCache(point(o), true, true);
    assert.ok(cell);
    const tx = pay.claimSpore(
      cfg,
      buyer,
      { cell, live: true, confirmations: 24 },
      clock,
      50000n,
      storage,
    );
    return send(o, "delivery", tx);
  }
  const delivery = await c.getTransactionNoCache(o.txs.delivery);
  if (delivery?.status !== "committed") return;
  assert.ok(
    delivery.transaction.outputs[0].lock.eq(wallet.lock) &&
      delivery.transaction.outputs[0].type?.args === o.asset,
  );
  pay.observeSecret(seller, point(o), delivery.transaction, now(), storage);
  const out = pay.bitcoinSpend(
    cfg,
    seller,
    f,
    roles.seller.scriptPubKey,
    250n,
    clock,
  );
  const tx = Transaction.fromRaw(ccc.bytesFrom(out.raw), {
    allowUnknownInputs: true,
  });
  assert.equal(tx.id, out.txid);
  assert.equal(tx.getOutput(0).amount, BigInt(o.price) - 250n);
  return postBtc(o, "receipt", {
    id: out.txid,
    fee: 250n,
    extract: () => ccc.bytesFrom(out.raw),
  });
}
async function listing(o, source) {
  const seller = session("seller"),
    buyer = session(o.buyer),
    price = BigInt(o.price);
  if (!o.txs.lock) {
    const { txHash } = await pay.createListing(
      seller,
      {
        source,
        anchor: await funding(o.anchor),
        price,
        depth: 6,
        maxFee: 1000000n,
        storage,
        dedicated: true,
        supportsPartialSigning: true,
      },
      1000n,
    );
    o.txs.lock = txHash;
    o.status = "lock";
    flush();
    return;
  }
  if (!o.txs.pay) {
    if (!(await ready(o.txs.lock, 24))) return;
    const quote = await pay.signListing(seller, point(o));
    const intent = {
      kind: "purchase",
      point: point(o),
      fee: 350n,
      storage,
      quote,
      funding: await funding(o.vout),
      expected: {
        sellerHash: actors.seller.lock.hash(),
        price,
        sporeId: o.asset,
        dataHash: ccc.hashCkb(source.outputData),
      },
    };
    const current = await pay.reviewListing(buyer, intent);
    buyer.signer.order = o;
    return pay.executeListing(buyer, intent, current.reviewId);
  }
  if (!o.txs.delivery && (await confirmations(o, "pay", 6))) {
    const tx = await pay.prepareListingSettlement(p, c, btc, point(o), 50000n);
    return send(o, "delivery", tx);
  }
}

async function refreshStock() {
  let free = 0n;
  const owned = new Set();
  for await (const cell of actors.seller.findCells({}, true)) {
    if (!cell.cellOutput.lock.eq(actors.seller.lock)) continue;
    if (!cell.cellOutput.type && cell.outputData === "0x")
      free += cell.cellOutput.capacity;
    if (
      cell.cellOutput.type &&
      pay.goodSpore(cell.cellOutput.type, cell.outputData, d.spore)
    ) {
      owned.add(cell.outPoint.txHash + ":" + cell.outPoint.index);
    }
  }
  s.liquid = Number(free / unit);
  for (const i of s.inventory)
    i.unavailable = !owned.has(i.hash + ":" + i.index);
  flush();
}
async function mintOne(m) {
  if (m.txs.mint) {
    if (!(await ready(m.txs.mint))) return;
    const a = {
      hash: m.txs.mint,
      index: 0,
      name: m.name,
      id: m.id,
      dataHash: m.dataHash,
      capacityCkb: 1000,
    };
    const out = await live(a);
    assert.ok(out.cellOutput.capacity === 1000n * unit);
    if (!s.inventory.some((i) => i.id === a.id))
      s.inventory.unshift(toItem(a, a.hash, out.outputData));
    m.confirmed = true;
    flush();
    return;
  }
  const info = getSporeScriptInfo(c);
  assert.ok(
    info.cobuild &&
      info.codeHash === d.spore.codeHash &&
      info.hashType === d.spore.hashType,
  );
  const tx = ccc.Transaction.from({});
  let total = 0n;
  for await (const cell of actors.seller.findCells({}, true)) {
    if (
      cell.cellOutput.type ||
      cell.outputData !== "0x" ||
      !cell.cellOutput.lock.eq(actors.seller.lock)
    )
      continue;
    if (!(await c.getCellLiveNoCache(cell.outPoint, true, true))) continue;
    tx.addInput(cell);
    total += cell.cellOutput.capacity;
    if (total > 1100n * unit) break;
  }
  assert.ok(total > 1100n * unit);
  const number = s.inventory.length + 1;
  const id = ccc.hashTypeId(tx.inputs[0], 0);
  const data = ccc.hexFrom(
    packRawSporeData({
      contentType: "image/svg+xml",
      content: ccc.hexFrom(new TextEncoder().encode(art(number))),
    }),
  );
  tx.addOutput(
    {
      lock: actors.seller.lock,
      type: { codeHash: info.codeHash, hashType: info.hashType, args: id },
      capacity: 1000n * unit,
    },
    data,
  );
  assert.ok(pay.goodSpore(tx.outputs[0].type, data, d.spore));
  await tx.addCellDepInfos(c, info.cellDeps);
  const built = await prepareSporeTransaction(actors.seller, tx, [
    assembleCreateSporeAction(tx.outputs[0], data),
  ]);
  const signed = await pay.fundAndSign(built, actors.seller, 1000n);
  assert.ok(
    signed.outputs.length === 2 &&
      signed.outputs.every((o) => o.lock.eq(actors.seller.lock)) &&
      !signed.outputs[1].type &&
      signed.outputsData[1] === "0x" &&
      signed.outputsData[0] === data &&
      signed.outputs[0].type.args === id &&
      signed.outputs[0].capacity === 1000n * unit,
  );
  m.id = id;
  m.name = "Ridge " + String(number).padStart(2, "0");
  m.dataHash = ccc.hashCkb(data);
  return send(m, "mint", signed);
}
async function cycle() {
  await refresh();
  for (const m of s.mints.filter((m) => !m.confirmed)) {
    try {
      await mintOne(m);
      delete m.error;
    } catch {
      m.error = true;
      console.error("Mint needs reconciliation");
    }
    flush();
  }
  for (const o of s.orders.filter((o) => o.status !== "done")) {
    try {
      if (o.txs.lock && !o.txs.delivery) {
        const r = await c.getTransactionNoCache(o.txs.lock);
        o.ckbDepth =
          r?.status === "committed"
            ? Math.max(0, s.ckbHeight - Number(r.blockNumber) + 1)
            : 0;
      }
      await step(o);
      delete o.notice;
    } catch (e) {
      o.notice = "retry";
      console.error(
        "Order",
        o.number,
        e.name,
        e.stack
          ?.split("\n")
          .find((l) => l.includes(" at ") && l.includes(".mjs:"))
          ?.slice(-90),
      );
    }
    flush();
  }
  if (
    s.orders.length > s.settled &&
    s.orders.every((o) => o.status === "done")
  ) {
    s.round++;
    s.settled = s.orders.length;
    flush();
  }
  await refreshStock();
}
import http from "node:http";
import { randomBytes } from "node:crypto";
import { authorize } from "./desk.mjs";
const token = randomBytes(24).toString("hex");
const types = {
  html: "text/html; charset=utf-8",
  css: "text/css",
  js: "text/javascript",
  png: "image/png",
  svg: "image/svg+xml",
  woff2: "font/woff2",
};
function snapshot() {
  const state = publicState(s);
  save("local/pay/merchant.json", state);
  return state;
}
function respond(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
function view(res) {
  return respond(res, 200, { ...publicState(s), session: token });
}
async function handle(req, res) {
  const path = req.url.split("?")[0];
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.headers.host !== "127.0.0.1:4193") return respond(res, 403, {});
  if (req.method === "GET" && path === "/pay/api/state") return view(res);
  if (req.method === "POST" && path === "/pay/api/action") {
    if (!authorize(req.headers, token)) return respond(res, 403, {});
    let data = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      data += chunk;
      if (data.length > 1024) return respond(res, 413, {});
    }
    const task = JSON.parse(data);
    if (task.action === "mint") {
      assert.ok(canMint(s));
      s.mints.push({ txs: {} });
    } else {
      assert.equal(task.action, "sell");
      reserve(s, task);
    }
    flush();
    view(res);
    void work();
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD")
    return respond(res, 405, {});
  if (path === "/pay" || path === "/pay/practice") {
    res.writeHead(308, { Location: path + "/" });
    res.end();
    return;
  }
  if (
    !/^\/pay\/(practice\/)?(index\.html|assets\/[\w.-]+\.(js|css|svg|png|woff2)|[\w-]+\.svg)?$/.test(
      path,
    )
  )
    return respond(res, 404, {});
  const file = "local" + path + (path.endsWith("/") ? "index.html" : "");
  if (!fs.existsSync(file)) return respond(res, 404, {});
  const body = fs.readFileSync(file);
  res.writeHead(200, {
    "Content-Type": types[file.split(".").pop()],
    "Cache-Control": "no-cache",
    "Content-Length": body.length,
  });
  res.end(body);
}
let busy = false,
  again = false;
async function work() {
  if (busy) {
    again = true;
    return;
  }
  busy = true;
  try {
    await cycle();
    snapshot();
  } catch (e) {
    console.error("Refresh paused", e.name);
  } finally {
    busy = false;
    if (again) {
      again = false;
      void work();
    }
  }
}
await init();
s.settled ??= 0;
await refreshStock();
snapshot();
http
  .createServer((req, res) => {
    void handle(req, res).catch(() => respond(res, 409, {}));
  })
  .listen(4193, "127.0.0.1", () => console.log("Pay Testnet3 · loopback 4193"));
setInterval(work, 30000);
void work();
