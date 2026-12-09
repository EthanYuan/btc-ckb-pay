import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Address, TEST_NETWORK, Script, Transaction } from "@scure/btc-signer";
import { packRawSporeData } from "@ckb-ccc/spore/advanced";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import * as pay from "../dist/index.js";
const h = (n) => "0x" + n.toString(16).padStart(2, "0").repeat(32);
const code = (n) => ({
  codeHash: h(n),
  hashType: "data2",
  cellDep: { out_point: { tx_hash: h(n), index: "0x0" }, dep_type: "code" },
});
const s = (n) => ccc.Script.from({ ...code(n), args: h(7) });
const config = {
  ...JSON.parse(readFileSync("../deployments/testnet.json")),
  spore: code(3),
  htlc: code(4),
};
const source = ccc.Cell.from({
  outPoint: { txHash: h(8), index: 0 },
  cellOutput: { capacity: 100000000000n, type: s(3), lock: s(1) },
  outputData: ccc.hexFrom(
    packRawSporeData({ contentType: "text/plain", content: "0x01" }),
  ),
});
const t = 1700000000;
const clock = { local: t + 500, tip: t + 510, bitcoinMedian: t, ckbMedian: t };
function vault() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };
}
function setup() {
  const b = pay.party("buyer"),
    a = pay.party("seller");
  const deal = pay.agree(config, {
    start: t,
    source,
    buyer: s(2),
    amount: 54000n,
    depth: 3,
    maxFee: 200000n,
    buyerKey: b.publicKey,
    sellerKey: a.publicKey,
    hash: b.hash,
  });
  const digest = pay.agreementHash(deal);
  const buyer = pay.newBundle(config, deal, b),
    seller = pay.newBundle(config, deal, a);
  const bv = vault(),
    sv = vault();
  const backup = JSON.stringify(buyer);
  assert.throws(() => pay.fundingRequest(config, buyer, digest));
  pay.verifyBackup(config, buyer, backup, digest, bv);
  pay.verifyBackup(config, seller, JSON.stringify(seller), digest, sv);
  const request = pay.fundingRequest(config, buyer, digest);
  const fund = new Transaction({ allowUnknownOutputs: true });
  fund.addInput({ txid: h(5).slice(2), index: 0 });
  fund.addOutput({ script: ccc.bytesFrom(request.script), amount: 54000n });
  const funding = {
    raw: ccc.hexFrom(fund.unsignedTx),
    vout: 0,
    confirmations: 3,
    live: true,
  };
  const tx = pay.sporeDeposit(config, seller, source, funding, clock);
  const cell = ccc.Cell.from({
    outPoint: { txHash: tx.hash(), index: 0 },
    cellOutput: tx.outputs[0],
    outputData: tx.outputsData[0],
  });
  const current = { cell, confirmations: 24, live: true };
  return {
    b,
    a,
    deal,
    digest,
    buyer,
    seller,
    bv,
    sv,
    backup,
    request,
    funding,
    current,
    tx,
  };
}
const destination = "0x0014" + "ab".repeat(20);
function spend(r, side, now = clock, fee = 500n) {
  return pay.bitcoinSpend(config, side, r.funding, destination, fee, now);
}
test("H-01 H-07 H-15 H-19 real payment script and signed spends without SPV", () => {
  const r = setup();
  const { script, witnessScript, address } = r.request;
  assert.equal(Address(TEST_NETWORK).decode(address).type, "wsh");
  assert.equal(
    script,
    "0x0020" + ccc.hexFrom(sha256(ccc.bytesFrom(witnessScript))).slice(2),
  );
  assert.deepEqual(
    Script.decode(ccc.bytesFrom(witnessScript)).filter(
      (i) => typeof i === "string",
    ),
    [
      "IF",
      "SIZE",
      "EQUALVERIFY",
      "SHA256",
      "EQUALVERIFY",
      "CHECKSIG",
      "ELSE",
      "CHECKLOCKTIMEVERIFY",
      "DROP",
      "CHECKSIG",
      "ENDIF",
    ],
  );
  assert.equal(r.tx.witnesses.length, 2);
  const claim = pay.claimSpore(config, r.buyer, r.current, clock, 1000n, r.bv);
  assert.equal(claim.outputs[0].lock.eq(s(2)), true);
  assert.throws(() => spend(r, r.seller));
  pay.observeSecret(r.seller, r.current.cell.outPoint, claim, t + 530, r.sv);
  const { raw } = spend(r, r.seller);
  const parsed = parseBitcoin(raw),
    [sig, secret, flag, path] = parsed.inputs[0].witness;
  assert.equal(ccc.hexFrom(secret), r.b.secret);
  assert.equal(ccc.hexFrom(flag), "0x01");
  assert.equal(ccc.hexFrom(path), witnessScript);
  assert.equal(parsed.outputs[0].amount, 53500n);
  const tx = Transaction.fromRaw(ccc.bytesFrom(raw), {
    allowUnknownInputs: true,
  });
  const msg = tx.preimageWitnessV0(0, path, 1, 54000n);
  assert.ok(
    secp256k1.verify(sig.slice(0, -1), msg, ccc.bytesFrom(r.a.publicKey), {
      format: "der",
      prehash: false,
    }),
  );
  assert.notEqual(spend(r, r.seller, clock, 900n).txid, parsed.txid);
});
test("H-04 H-17 H-18 check the actual funding and both seller clocks", () => {
  const r = setup();
  const run = (funding, now = clock, cell = source) =>
    pay.sporeDeposit(config, r.seller, cell, funding, now);
  for (const bad of [
    { live: false },
    { confirmations: 2 },
    { vout: 1 },
    { raw: setup().funding.raw },
  ])
    assert.throws(() => run({ ...r.funding, ...bad }));
  for (const change of [{ local: t + 7200 }, { tip: t + 18001 }])
    assert.throws(() => run(r.funding, { ...clock, ...change }));
  const wrong = source.clone();
  wrong.outputData = "0x1234";
  assert.throws(() => run(r.funding, clock, wrong));
  const other = structuredClone(r.deal);
  other.btcRefund++;
  assert.throws(() => pay.newBundle(config, other, r.b));
  assert.throws(() => pay.verifyBackup(config, r.buyer, r.backup, h(2), r.bv));
});
test("H-05 H-06 H-11 H-13 H-24 independent medians and both refund paths", () => {
  const r = setup();
  const end = { ...clock, bitcoinMedian: t + 57600, ckbMedian: t + 28799 };
  assert.throws(() => spend(r, r.buyer, end));
  assert.throws(() => pay.refundSpore(config, r.deal, r.current, end, 20n));
  const now = {
    ...end,
    bitcoinMedian: end.bitcoinMedian + 1,
    ckbMedian: end.ckbMedian + 1,
  };
  const refund = pay.refundSpore(config, r.deal, r.current, now, 20n);
  assert.equal(refund.inputs[0].since, pay.ABS | BigInt(t + 28800));
  assert.ok(refund.outputs[0].lock.eq(s(1)));
  const btc = spend(r, r.buyer, now),
    raw = Transaction.fromRaw(ccc.bytesFrom(btc.raw), {
      allowUnknownInputs: true,
    });
  assert.equal(raw.lockTime, t + 57600);
  assert.equal(raw.getInput(0).sequence, 0xfffffffe);
  const [sig, empty, script] = raw.getInput(0).finalScriptWitness;
  assert.equal(empty.length, 0);
  assert.ok(
    secp256k1.verify(
      sig.slice(0, -1),
      raw.preimageWitnessV0(0, script, 1, 54000n),
      ccc.bytesFrom(r.b.publicKey),
      { format: "der", prehash: false },
    ),
  );
  const status = pay.swapClocks(r.deal, { ...clock, bitcoinMedian: t + 3600 });
  assert.equal(status.sellerSeconds, Math.min(57600 - 3600, 50400 - 500));
  assert.equal(btc.competitionPossible, true);
});
test("H-02 H-03 H-12 H-16 reject late, wrong, malformed and unconfirmed claims", () => {
  const r = setup();
  const run = (c, n = clock) =>
    pay.claimSpore(config, r.buyer, c, n, 10n, r.bv);
  assert.throws(() => run({ ...r.current, confirmations: 23 }));
  assert.throws(() => run({ ...r.current, live: false }));
  for (const now of [{ local: t + 25200 }, { tip: t + 25200 }])
    assert.throws(() => run(r.current, { ...clock, ...now }));
  for (const field of ["codeHash", "hashType", "args"]) {
    const cell = r.current.cell.clone();
    cell.cellOutput.lock[field] = field === "hashType" ? "type" : h(9);
    assert.throws(() => run({ ...r.current, cell }));
  }
  const claim = run(r.current);
  const wrong = claim.clone();
  wrong.setWitnessArgs(0, {
    lock: "0x0000000021000000" + r.b.secret.slice(2) + "00",
  });
  assert.throws(() =>
    pay.observeSecret(r.seller, r.current.cell.outPoint, wrong, t, r.sv),
  );
  assert.throws(() =>
    pay.observeSecret(r.seller, source.outPoint, claim, t, r.sv),
  );
  assert.throws(() => spend(r, { ...r.seller, secret: r.b.secret + "00" }));
});
test("H-08 H-09 H-10 H-23 H-25 H-26 backup, failed writes, early observation and reopening", () => {
  const r = setup(),
    old = pay.importBundle(config, r.backup, r.digest);
  assert.equal(old.disclosure, "unknown");
  assert.equal(r.buyer.disclosure, "notBroadcastHere");
  assert.throws(() =>
    pay.claimSpore(config, r.buyer, r.current, clock, 50n, {
      getItem: () => null,
      setItem: () => {},
    }),
  );
  const claim = pay.claimSpore(config, r.buyer, r.current, clock, 50n, r.bv);
  assert.equal(
    pay.loadBundle(config, r.digest, "buyer", r.bv).disclosure,
    "possiblyPublic",
  );
  assert.equal(
    pay.importBundle(config, JSON.stringify(r.buyer), r.digest).disclosure,
    "possiblyPublic",
  );
  assert.equal(
    pay.importBundle(config, r.backup, r.digest).disclosure,
    "unknown",
  );
  assert.equal(old.disclosure, "unknown");
  pay.observeSecret(r.seller, r.current.cell.outPoint, claim, t + 530, r.sv);
  const saved = pay.loadBundle(config, r.digest, "seller", r.sv);
  assert.equal(saved.secret, r.b.secret);
  assert.equal(
    spend(r, pay.importBundle(config, JSON.stringify(saved), r.digest)).txid,
    spend(r, r.seller).txid,
  );
  assert.throws(() =>
    pay.importBundle(
      config,
      JSON.stringify({ ...saved, privateKey: r.b.privateKey }),
      r.digest,
    ),
  );
  assert.throws(() =>
    pay.importBundle(
      config,
      JSON.stringify({ ...saved, secret: h(0) }),
      r.digest,
    ),
  );
});
test("H-08 H-09 H-23 H-26 recover by script after replacement and track both chains separately", async () => {
  const r = setup(),
    o = r.deal;
  const claim = pay.claimSpore(config, r.buyer, r.current, clock, 1000n, r.bv);
  const { cell } = r.current;
  const hit = { txHash: cell.outPoint.txHash, cellIndex: 0n, isInput: false };
  let spent = false;
  const ckb = {
    async getHeaderByNumberNoCache(n) {
      return {
        number: BigInt(n),
        hash: n === 0 ? config.ckbGenesis : h(4),
        timestamp: BigInt(t) * 1000n,
      };
    },
    async getTipHeader() {
      return { number: 124n, timestamp: BigInt(t) * 1000n };
    },
    async *findTransactionsByLock(lock) {
      assert.ok(lock.eq(cell.cellOutput.lock));
      if (spent) yield { isInput: true, txHash: claim.hash() };
      yield hit;
    },
    async getTransactionNoCache(hash) {
      return {
        transaction: hash === claim.hash() ? claim : r.tx,
        status: "committed",
        blockNumber: 100n,
        blockHash: h(4),
      };
    },
    async getCellLiveNoCache() {
      return spent ? undefined : cell;
    },
  };
  const txid = parseBitcoin(r.funding.raw).txid;
  const btc = {
    async hash() {
      return config.bitcoinGenesis;
    },
    async *transactions(script) {
      assert.equal(script, r.request.script);
      yield { txid, vout: [{ scriptpubkey: script.slice(2), value: 54000 }] };
    },
    async raw(id) {
      assert.equal(id, txid);
      return r.funding.raw;
    },
    async status() {
      return 80;
    },
    async height() {
      return 83;
    },
    async outspend() {
      return undefined;
    },
  };
  r.seller.funding = { txid: h(5).slice(2), vout: 8 };
  const restored = await pay.reopenSwap(config, r.seller, ckb, btc, r.sv, t);
  assert.equal(restored.funding[0].point.txid, txid);
  assert.equal(restored.deposits[0].status, "locked");
  assert.equal(restored.backupChanged, true);
  const local = pay.loadBundle(config, r.digest, "seller", r.sv);
  assert.equal(local.funding.txid, txid);
  assert.equal(local.deposit.txHash, cell.outPoint.txHash);
  spent = true;
  const final = await pay.reopenSwap(config, r.seller, ckb, btc, r.sv, t + 501);
  assert.equal(final.deposits[0].status, "claimed");
  assert.equal(final.funding[0].status, "locked");
  assert.equal(
    pay.loadBundle(config, r.digest, "seller", r.sv).secret,
    r.b.secret,
  );
  const paid = spend(r, r.seller);
  btc.outspend = async () => paid.txid;
  btc.raw = async (id) => (id === paid.txid ? paid.raw : r.funding.raw);
  const end = await pay.reopenSwap(config, r.seller, ckb, btc, r.sv, t + 530);
  assert.equal(end.funding[0].status, "claimed");
  btc.status = async (id) => (id === paid.txid ? null : 80);
  const pending = await pay.reopenSwap(
    config,
    r.seller,
    ckb,
    btc,
    r.sv,
    t + 540,
  );
  assert.equal(pending.funding[0].status, "pendingClaim");
});
test("H-19 read the unconfirmed claim by transaction id and keep the verified secret", async () => {
  const r = setup();
  const claim = pay.claimSpore(config, r.buyer, r.current, clock, 1000n, r.bv);
  const ckb = {
    getTransactionNoCache: async () => ({
      status: "pending",
      transaction: claim,
    }),
  };
  await pay.observeClaim(
    ckb,
    r.seller,
    r.current.cell.outPoint,
    claim.hash(),
    t + 530,
    r.sv,
  );
  assert.equal(
    pay.loadBundle(config, r.digest, "seller", r.sv).secret,
    r.b.secret,
  );
});
test("H-02 H-03 H-04 H-11 check length independently of hash, price, network, recipient and fee", async () => {
  const r = setup(),
    secret = r.b.secret + "00",
    bad = { ...r.deal, hash: ccc.hexFrom(sha256(ccc.bytesFrom(secret))) };
  assert.throws(() => pay.checkSecret(bad, secret));
  const wrong = new Transaction({ allowUnknownOutputs: true });
  wrong.addInput({ txid: h(6).slice(2), index: 0 });
  wrong.addOutput({ amount: 53999n, script: ccc.bytesFrom(r.request.script) });
  assert.throws(() =>
    pay.fundingPoint(r.deal, {
      ...r.funding,
      raw: ccc.hexFrom(wrong.unsignedTx),
    }),
  );
  assert.throws(() =>
    pay.newBundle({ ...config, bitcoinGenesis: h(0) }, r.deal, r.b),
  );
  const now = { ...clock, bitcoinMedian: t + 60000 };
  for (const fee of [0n, 54000n])
    assert.throws(() => spend(r, r.buyer, now, fee));
  assert.throws(() =>
    pay.bitcoinSpend(config, r.buyer, r.funding, "0x6a", 3n, now),
  );
  assert.throws(() =>
    pay.bitcoinSpend(
      config,
      r.buyer,
      { ...r.funding, live: false },
      destination,
      3n,
      now,
    ),
  );
  const signed = spend(r, r.buyer, now);
  const btc = {
    profile: config,
    hash: async () => h(0),
    send: async () => new Response(signed.txid),
  };
  await assert.rejects(pay.broadcastBitcoin(btc, signed));
  btc.hash = async () => config.bitcoinGenesis;
  assert.equal(await pay.broadcastBitcoin(btc, signed), signed.txid);
});
test("H-08 H-09 importing a genuine bundle of a different order must fail immediately", () => {
  const r = setup(),
    other = setup();
  assert.throws(
    () => pay.importBundle(config, r.backup, other.digest),
    /wrong backup/,
  );
});
