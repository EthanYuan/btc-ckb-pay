import test from "node:test";
import assert from "node:assert/strict";
import { ccc } from "@ckb-ccc/core";
import {
  packRawSporeData,
  unpackCommonCobuildProof,
} from "@ckb-ccc/spore/advanced";
import { readFileSync } from "node:fs";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { Transaction } from "@scure/btc-signer";
import * as pay from "../dist/index.js";
const hex = (n, count = 32) =>
  "0x" + n.toString(16).padStart(2, "0").repeat(count);
const key = secp256k1.utils.randomSecretKey(),
  pub = secp256k1.getPublicKey(key),
  pkh = ccc.hexFrom(ccc.btcEcdsaPublicKeyHash(pub));
const code = (n) => ({
  codeHash: hex(n),
  hashType: "data2",
  cellDep: { out_point: { tx_hash: hex(n), index: "0x0" }, dep_type: "code" },
});
const script = (n, args = "0x") => ccc.Script.from({ ...code(n), args });
const seller = script(1, "0x04" + pkh.slice(2) + "00"),
  buyer = script(2),
  spv = script(3);
const d = {
  version: 0,
  omni: code(1),
  order: code(4),
  spore: code(5),
  xudt: code(6),
  htlc: code(7),
  spv: {
    typeHash: spv.hash(),
    script: {
      code_hash: spv.codeHash,
      hash_type: spv.hashType,
      args: spv.args,
    },
    proofRpc: "https://example.invalid",
  },
};
const profile = {
  ...JSON.parse(readFileSync("../deployments/testnet.json")),
  deployment: d,
};
const now = 1700000000,
  inst = {
    instance: spv.hash(),
    tip: 900,
    bitcoinHeight: 901,
    infoMs: now * 1000,
    hash: hex(9).slice(2),
    bitcoinHash: hex(9).slice(2),
    probeInstance: spv.hash(),
  };
const wallet = {
  ckbGenesis: profile.ckbGenesis,
  bitcoinGenesis: profile.bitcoinGenesis,
  walletGenesis: profile.bitcoinGenesis,
  pkh,
  publicKey: ccc.hexFrom(pub),
  script: "0x0014" + pkh.slice(2),
};
const req = { kind: "request", memo: "0x1234", amount: 200000n, seller };
const terms = {
  version: 0,
  mode: 0,
  spvTypeHash: spv.hash(),
  payerPkh: hex(0, 20),
  payeeScript: wallet.script,
  amount: 200000n,
  deadline: 1000,
  depth: 6,
  wait: 3600n,
  stall: 259200n,
  fallback: pay.ABS | BigInt(now + 2592000),
  maxFee: 1000000n,
  recipient: seller,
  refund: seller,
};
const draft = { terms, capacity: 90000000000n, data: "0x1234" };
const outPoint = ccc.OutPoint.from({ txHash: hex(8), index: 0 });
function order(change = {}, q = req, extra = {}) {
  const draft2 = { ...draft, terms: { ...terms, ...change }, ...extra };
  const cell = ccc.Cell.from({
    outPoint,
    cellOutput: {
      capacity: draft2.capacity,
      type: draft2.type,
      lock: script(4, pay.encodeOrder(draft2.terms)),
    },
    outputData: draft2.data,
  });
  return {
    ...pay.readOrder(profile, cell, hex(7)),
    createdAt: now,
    confirmations: 24,
    live: true,
  };
}
const state = { wallet, now, health: inst };
const buyerContext = {
  ...state,
  identityVerified: true,
  history: "clear",
  pending: false,
  confirmed: true,
  inputsVerified: true,
  deliveryBytes: 6000,
};
test("D-02 D-63 D-71 request uses deployment and all applicable guards", () => {
  const o = order();
  assert.equal(pay.checkDraft(profile, draft, req, state).canLock, true);
  assert.equal(
    pay.checkBeforePayment(profile, o, req, buyerContext).canPay,
    true,
  );
  for (const change of [
    { stall: 0n },
    { wait: 500000n },
    { amount: 200001n },
    { maxFee: 100000001n },
    { depth: 1 },
    { deadline: 910 },
    { fallback: 1000n },
    { recipient: buyer },
    { payerPkh: pkh },
    { mode: 4 },
  ]) {
    assert.equal(
      pay.checkDraft(
        profile,
        { ...draft, terms: { ...terms, ...change } },
        req,
        state,
      ).canLock,
      false,
      JSON.stringify(change, (_, v) => (typeof v === "bigint" ? String(v) : v)),
    );
    assert.equal(
      pay.checkBeforePayment(profile, order(change), req, buyerContext).canPay,
      false,
    );
  }
  const bad = order();
  bad.cell.cellOutput.lock.hashType = "type";
  assert.throws(() => pay.readOrder(profile, bad.cell, bad.blockHash));
  assert.throws(() =>
    pay.readOrder({ ...profile, deployment: null }, o.cell, o.blockHash),
  );
  assert.equal(
    pay.readOrder(
      { ...profile, deployment: null, previous: [d] },
      o.cell,
      o.blockHash,
    ).deployment,
    d,
  );
});
test("D-20 D-45 D-05 D-06 D-58 compare actual goods and minimum net amount", () => {
  const direct = { payerPkh: pkh, recipient: buyer };
  const ck = {
    kind: "ckb",
    seller,
    buyer,
    amount: 200000n,
    minCapacity: 89999000000n,
    payerPkh: pkh,
  };
  const ok = (o, q) =>
    pay.checkBeforePayment(profile, o, q, buyerContext).canPay;
  assert.ok(ok(order(direct), ck));
  assert.ok(!ok(order(direct), { ...ck, minCapacity: ck.minCapacity + 1n }));
  assert.ok(!ok(order({ ...direct, payerPkh: hex(1, 20) }), ck));
  const type = script(5, hex(4));
  for (const mime of ["text/plain", "text/plain;mutant[]=0x00"]) {
    const data = ccc.hexFrom(
      packRawSporeData({ contentType: mime, content: "0xab" }),
    );
    const quote = { ...ck, kind: "spore", type, data };
    const o = order(direct, quote, { type, data });
    assert.equal(ok(o, quote), mime === "text/plain");
    assert.equal(ok(o, { ...quote, data: "0xff" }), false);
    if (mime === "text/plain") {
      const tx = pay.reclaim(o, "fallback", now + 2592000, {}, 500n);
      assert.equal(
        unpackCommonCobuildProof(tx.witnesses.at(-1)).value.message.actions
          .length,
        1,
      );
    }
  }
  const token = script(6, hex(8)),
    data = ccc.hexFrom(ccc.numToBytes(23, 16));
  const q = { ...ck, kind: "xudt", type: token, quantity: 23n };
  assert.ok(ok(order(direct, q, { type: token, data }), q));
  for (const [ty, n] of [
    [script(6, hex(7)), 23n],
    [token, 24n],
    [script(6, hex(8) + "01000000"), 23n],
  ]) {
    assert.equal(
      ok(order(direct, q, { type: ty, data }), {
        ...q,
        quantity: n,
        type: ty === token || ty.args.length === 74 ? ty : token,
      }),
      false,
    );
  }
});
test("D-64 D-59 D-57 fail closed on node, proof, wallet and size errors", () => {
  for (const changes of [{ live: false }, { confirmations: 23 }])
    assert.ok(
      !pay.checkBeforePayment(
        profile,
        { ...order(), ...changes },
        req,
        buyerContext,
      ).canPay,
    );
  for (const changes of [
    { history: "unconfirmed" },
    { history: "confirmed" },
    { pending: true },
    { identityVerified: false },
    { confirmed: false },
    { inputsVerified: false },
    { deliveryBytes: 500001 },
    { wallet: { ...wallet, walletGenesis: "other" } },
    ...[
      { tip: 894 },
      { infoMs: (now - 7201) * 1000 },
      { bitcoinHash: "bad" },
      { probeInstance: "bad" },
    ].map((h) => ({ health: { ...inst, ...h } })),
  ]) {
    assert.equal(
      pay.checkBeforePayment(profile, order(), req, {
        ...buyerContext,
        ...changes,
      }).canPay,
      false,
    );
  }
});
test("D-72 D-65 D-70 separate proof readiness, wait, stall and fallback clocks", () => {
  const o = order();
  for (const [tip, phase] of [
    [985, "waitingForProof"],
    [986, "deliverNow"],
    [1006, "deliverBeforeLatestSafeMoment"],
  ]) {
    const s = pay.progress(o.terms, {
      minedAt: 980,
      tip,
      proofAvailable: tip >= 986,
      firstMedian: tip === 1006 ? now : undefined,
      infoMs: now * 1000,
      median: now,
    });
    assert.equal(s.phase, phase);
    assert.equal(s.latestSafeMoment, tip === 1006 ? now + 3600 : null);
  }
  const p = pay.progress(
    { ...terms, fallback: pay.ABS | BigInt(now + 50) },
    {
      minedAt: 1000,
      tip: 1006,
      proofAvailable: true,
      firstMedian: now,
      infoMs: now * 1000,
      median: now,
    },
  );
  assert.equal(p.latestSafeMoment, now + 50);
  assert.throws(() => pay.reclaim(o, "fallback", now + 2591999, {}, 10n));
  const client = {
    height: 1006,
    instance: spv.hash(),
    outPoint,
    blockHash: hex(4),
    createdMs: now * 1000 + 1,
  };
  assert.throws(() => pay.reclaim(o, "wait", now + 3600, { client }, 10n));
  assert.equal(
    pay.reclaim(o, "wait", now + 3601, { client }, 10n).inputs[0].since,
    pay.ABS | BigInt(now + 3601),
  );
  assert.throws(() =>
    pay.reclaim(
      o,
      "wait",
      now + 3601,
      { client: { ...client, height: 1005 } },
      10n,
    ),
  );
  assert.throws(() =>
    pay.reclaim(
      o,
      "stall",
      now + 259201,
      { info: { ...client, instance: hex(6) } },
      10n,
    ),
  );
});
test("D-03 CCC recovers seller key from group head and covers extra witnesses", async () => {
  const inputs = [buyer, seller, seller].map((lock, i) => ({
    previousOutput: { txHash: hex(i + 1), index: 0 },
    cellOutput: { lock, capacity: 10000000000n },
    outputData: "0x",
  }));
  const tx = ccc.Transaction.from({
    inputs,
    witnesses: ["0x00", "0x", "0x0155", "0x88"],
  });
  tx.setWitnessArgs(1, { lock: new Uint8Array(85) });
  const { message } = await tx.getSignHashInfo(seller, {});
  const msg = ccc.messageHashBtcEcdsa(
    "CKB (Bitcoin Layer) transaction: " + message,
  );
  const sig = secp256k1.sign(msg, key, { prehash: false, format: "recovered" });
  const lock = ccc.bytesConcat(
    "0x5500000010000000550000005500000041000000",
    [sig[0] + 31],
    sig.slice(1),
  );
  tx.setWitnessArgs(1, { lock });
  assert.equal(await pay.verifySeller(d, seller, wallet.script, tx, {}), true);
  assert.equal(
    await pay.verifySeller(d, seller, "0x0014" + hex(1, 20).slice(2), tx, {}),
    false,
  );
  tx.setWitness(3, "0x89");
  assert.equal(await pay.verifySeller(d, seller, wallet.script, tx, {}), false);
});
const v = JSON.parse(
  readFileSync("../build/spv/verification/vectors/cell-commitment-v0.json"),
).buyer_authorization;
const coin = { previousTx: "0x" + v.previous_tx_stripped_hex, vout: 0 };
test("D-02 D-24 D-48 a request needs no payer, receipt identifies its own input", () => {
  const o = order(),
    plan = pay.planPayment(profile, o, req, [coin], 500n, wallet.script);
  assert.equal(plan.authVin, undefined);
  assert.equal(plan.instruction.amountSats, "200000");
  const t = Transaction.fromPSBT(ccc.bytesFrom(plan.psbt), {
    allowUnknownOutputs: true,
  });
  assert.equal(t.getOutput(0).amount, 200000n);
  const candidate = { raw: ccc.hexFrom(t.unsignedTx), height: 950 };
  const verified = pay.matchPayment(o, candidate);
  assert.equal(verified.payVout, 0);
  assert.throws(() => pay.matchPayment({ ...o, blockHash: hex(3) }, candidate));
  assert.throws(() => pay.matchPayment(o, { ...candidate, height: 1001 }));
  assert.throws(() =>
    pay.matchPayment(
      { ...o, terms: { ...o.terms, amount: 200001n } },
      candidate,
    ),
  );
  const result = pay.buildDelivery(
    o,
    candidate,
    { dep: pay.dep(code(2)), proof: "0x1234" },
    1000n,
  );
  assert.equal(result.outputs[0].lock.eq(seller), true);
  assert.equal(result.headerDeps[0], o.blockHash);
  assert.equal(pay.inspectSpend(o, result).amountSats, "200000");
  const refunded = pay.reclaim(o, "fallback", now + 2592000, {}, 0n);
  assert.equal(pay.inspectSpend(o, refunded).result, "reclaimed");
  const other = order({ payerPkh: pkh, recipient: buyer });
  assert.throws(() =>
    pay.planPayment(
      profile,
      other,
      { ...req, kind: "ckb", buyer },
      [coin],
      500n,
      wallet.script,
    ),
  );
  assert.throws(() =>
    pay.buildDelivery(
      o,
      candidate,
      { dep: pay.dep(code(2)), proof: "0x1234" },
      1000001n,
    ),
  );
});
test("D-05 D-06 D-01 zero-balance recipient needs no extra CKB input", () => {
  for (const kind of ["ckb", "spore", "xudt"]) {
    const ty =
      kind === "ckb" ? undefined : script(kind === "spore" ? 5 : 6, hex(3));
    const q = {
      kind,
      seller,
      buyer,
      payerPkh: "0x" + v.payer_pkh_hex,
      amount: terms.amount,
      minCapacity: 89000000000n,
    };
    const data =
      kind === "spore"
        ? ccc.hexFrom(
            packRawSporeData({ contentType: "text/plain", content: "0x01" }),
          )
        : hex(1, 16);
    const o = order({ payerPkh: q.payerPkh, recipient: buyer }, q, {
      type: ty,
      data,
    });
    const plan = pay.planPayment(profile, o, q, [coin], 500n, wallet.script);
    const t = Transaction.fromPSBT(ccc.bytesFrom(plan.psbt), {
      allowUnknownOutputs: true,
    });
    const candidate = {
      raw: ccc.hexFrom(t.unsignedTx),
      height: 950,
      previous: [coin.previousTx],
    };
    const tx = pay.buildDelivery(
      o,
      candidate,
      { dep: pay.dep(code(2)), proof: "0xab" },
      1000n,
    );
    assert.equal(tx.inputs.length, 1);
    assert.ok(tx.outputs[0].lock.eq(buyer));
    assert.equal(tx.outputsData[0], data);
    assert.equal(tx.witnesses.length, kind === "spore" ? 2 : 1);
    assert.equal(pay.inspectSpend(o, tx).result, "delivered");
    assert.ok(tx.outputs[0].capacity >= q.minCapacity);
    const spend = ccc.Transaction.from({
      inputs: [{ previousOutput: { txHash: tx.hash(), index: 0 } }],
      outputs: [{ lock: seller, capacity: tx.outputs[0].capacity - 1000n }],
    });
    assert.equal(spend.inputs[0].previousOutput.txHash, tx.hash());
  }
});
const source = new Transaction({ allowUnknownOutputs: true });
source.addInput({ txid: hex(7).slice(2), index: 3 });
source.addOutput({ amount: 222222n, script: ccc.bytesFrom(wallet.script) });
const mine = { previousTx: ccc.hexFrom(source.unsignedTx), vout: 0 };
const memory = () => {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
  };
};
function scenario(overrides = {}) {
  const storage = memory(),
    calls = [],
    o = order();
  const plan = pay.planPayment(profile, o, req, [mine], 500n, wallet.script);
  const review = async () => ({
    order: o,
    plan,
    context: buyerContext,
    checks: pay.checkBeforePayment(profile, o, req, buyerContext),
  });
  const signer = {
    async signPsbt(psbt) {
      calls.push("sign");
      const tx = Transaction.fromPSBT(ccc.bytesFrom(psbt), {
        allowUnknownOutputs: true,
      });
      tx.sign(key);
      tx.finalize();
      return ccc.hexFrom(tx.toPSBT());
    },
    async broadcastPsbt(psbt) {
      calls.push("send");
      return (
        "0x" +
        Transaction.fromPSBT(ccc.bytesFrom(psbt), { allowUnknownOutputs: true })
          .id
      );
    },
  };
  return { calls, storage, review, signer, plan, ...overrides };
}
test("D-52 D-64 preserve the instruction before signing, suppress a retry after restart", async () => {
  const s = scenario();
  const r = await pay.payWithWallet(s);
  assert.equal(r.txid.length, 64);
  assert.deepEqual(s.calls, ["sign", "send"]);
  assert.equal(pay.savedPayment(s.storage, s.plan.instruction).txid, r.txid);
  await assert.rejects(pay.payWithWallet(s), /pending/);
  const again = scenario();
  again.signer.broadcastPsbt = async () => {
    throw Error("transport");
  };
  await assert.rejects(pay.payWithWallet(again), /transport/);
  await assert.rejects(pay.payWithWallet(again), /pending/);
  assert.equal(again.calls.length, 1);
});
test("D-50 D-59 recheck chain and payment after the wallet prompt, never send on a storage failure", async () => {
  for (const bad of ["order", "check", "storage", "lateStorage"]) {
    const s = scenario(),
      base = s.review;
    let n = 0;
    s.review = async () => {
      const a = await base();
      if (++n === 2) {
        if (bad === "order")
          a.plan = {
            ...a.plan,
            instruction: { ...a.plan.instruction, orderBlockHash: hex(3) },
          };
        if (bad === "check") a.checks.canPay = false;
      }
      return a;
    };
    if (bad === "storage") s.storage.setItem = () => {};
    if (bad === "lateStorage") {
      const set = s.storage.setItem;
      s.storage.setItem = (k, v) => {
        if (!JSON.parse(v).txid) set(k, v);
      };
    }
    await assert.rejects(pay.payWithWallet(s));
    assert.deepEqual(s.calls, bad === "storage" ? [] : ["sign"]);
  }
});
test("D-48 D-52 script history ignores a bad payment, checks later pages and fails closed on an outage", async () => {
  const { plan } = scenario(),
    o = order();
  const tx = Transaction.fromPSBT(ccc.bytesFrom(plan.psbt), {
    allowUnknownOutputs: true,
  });
  const raw = ccc.hexFrom(tx.unsignedTx),
    valid = { raw, height: 999 };
  const scan = async function* () {
    yield { raw: mine.previousTx, height: 15 };
    yield { ...valid, height: 1001 };
    yield { ...valid, height: null };
    yield valid;
  };
  assert.equal((await pay.history(o, scan())).status, "confirmed");
  assert.equal(
    (
      await pay.history(
        o,
        (async function* () {
          yield { ...valid, height: null };
        })(),
      )
    ).status,
    "unconfirmed",
  );
  assert.equal(
    (
      await pay.history(
        o,
        (async function* () {
          yield { ...valid, height: 1001 };
        })(),
      )
    ).status,
    "clear",
  );
  await assert.rejects(
    pay.history(
      o,
      (async function* () {
        throw Error("offline");
      })(),
    ),
    /offline/,
  );
});
test("D-02 D-50 receipts follow the canonical spend of the exact outpoint", async () => {
  const o = order(),
    tx = pay.reclaim(o, "fallback", now + 2592000, {}, 0n);
  const c = {
    async *findTransactionsByLock() {
      yield { txHash: tx.hash(), isInput: true };
    },
    getTransactionNoCache: async () => ({
      transaction: tx,
      status: "committed",
      blockHash: hex(4),
      blockNumber: 100n,
    }),
    getHeaderByNumberNoCache: async () => ({ hash: hex(4) }),
  };
  assert.equal((await pay.receipt(c, o)).result, "reclaimed");
  assert.equal(
    await pay.receipt(c, {
      ...o,
      cell: ccc.Cell.from({
        ...o.cell,
        outPoint: { txHash: hex(5), index: 0 },
      }),
    }),
    undefined,
  );
  c.getHeaderByNumberNoCache = async () => ({ hash: hex(5) });
  await assert.rejects(pay.receipt(c, o), /canonical/);
});
test("D-65 D-70 prior 37 timestamps give the median, not the timestamp of the new client", async () => {
  const c = {
    getHeaderByNumberNoCache: async (n) => ({ timestamp: 1000n * n }),
  };
  assert.equal(await pay.ckbMedian(c, 50n), 31);
  c.getHeaderByNumberNoCache = async () => undefined;
  await assert.rejects(pay.ckbMedian(c, 50n));
});
test("D-59 the CCC wallet, CKB RPC and Bitcoin service must all match the profile", async () => {
  const { Address, TEST_NETWORK } = await import("@scure/btc-signer");
  const signer = {
    client: {
      getHeaderByNumberNoCache: async () => ({ hash: profile.ckbGenesis }),
    },
    getBtcPublicKey: async () => pub,
    getBtcAccount: async () =>
      Address(TEST_NETWORK).encode({ type: "wpkh", hash: ccc.bytesFrom(pkh) }),
  };
  const btc = { hash: async () => profile.bitcoinGenesis };
  const read = () =>
    pay.readWallet(profile, signer, btc, async () => profile.bitcoinGenesis);
  assert.deepEqual(await read(), wallet);
  await assert.rejects(
    pay.readWallet(profile, signer, btc, async () => "wrong"),
  );
  signer.client.getHeaderByNumberNoCache = async () => ({ hash: hex(0) });
  await assert.rejects(read());
  signer.client.getHeaderByNumberNoCache = async () => ({
    hash: profile.ckbGenesis,
  });
  btc.hash = async () => "other";
  await assert.rejects(read());
});
test("D-51 D-02 D-52 scan all history pages, detect a stalled service and an already spent coin", async () => {
  const { parseBitcoin } = await import("@ckb-ccc/bitcoin");
  const txid = parseBitcoin(mine.previousTx).txid;
  let pages = 0;
  const btc = new pay.Esplora(profile, async (url) => {
    if (url.endsWith("/hex")) return new Response(mine.previousTx.slice(2));
    if (url.endsWith("/outspend/0"))
      return Response.json({ spent: true, txid });
    if (url.endsWith("/mempool")) return Response.json([]);
    pages++;
    return Response.json(
      Array.from({ length: 25 }, () => ({ txid, vout: [] })),
    );
  });
  await assert.rejects(btc.verifyCoins([mine]), /spent/);
  await assert.rejects(async () => {
    for await (const row of btc.transactions(wallet.script))
      assert.equal(row.txid, txid);
  }, /repeated/);
  assert.equal(pages, 2);
});
test("D-01 D-51 never broadcast after rejected VM preflight", async () => {
  const tx = pay.reclaim(order(), "fallback", now + 2592000, {}, 0n);
  let sent = false;
  const c = {
    estimateCycles: async () => {
      throw Error("bad proof");
    },
    sendTransaction: async () => {
      sent = true;
      return tx.hash();
    },
  };
  await assert.rejects(pay.submit(c, tx), /bad proof/);
  assert.equal(sent, false);
  c.estimateCycles = async () => 123n;
  assert.equal(await pay.submit(c, tx), tx.hash());
});
test("D-66 D-71 resolve old proof endpoints by the exact SPV type and reject duplicate releases", () => {
  const m = JSON.parse(readFileSync("../deployments/testnet.json"));
  const nodes = JSON.parse(readFileSync("../config/pay.testnet.json"));
  const publicD = structuredClone(d);
  delete publicD.spv.proofRpc;
  m.previous = [publicD];
  assert.throws(() => pay.connectProfile(m, nodes), /missing proof/);
  nodes.proofs[d.spv.typeHash] = d.spv.proofRpc;
  const p = pay.connectProfile(m, nodes);
  assert.equal(p.previous[0].spv.proofRpc, d.spv.proofRpc);
  assert.throws(
    () => pay.connectProfile({ ...m, deployment: publicD }, nodes),
    /ambiguous/,
  );
  publicD.spv.script.args = "0x77";
  assert.throws(() => pay.connectProfile(m, nodes), /SPV script/);
});

test("D-03 D-54 a CKB seller may specify an independent BTC script", () => {
  const owner = script(9, hex(9, 20));
  const q = { ...req, seller: owner, payeeScript: "0x0014" + "ca".repeat(20) };
  const patch = { recipient: owner, refund: owner, payeeScript: q.payeeScript };
  const a = { ...draft, terms: { ...terms, ...patch } };
  assert.equal(pay.checkDraft(profile, a, q, state).canLock, true);
  assert.equal(
    pay.checkBeforePayment(profile, order(patch), q, buyerContext).canPay,
    true,
  );
  for (const payeeScript of [wallet.script, "0x6a", "0x", "0x0014"]) {
    const changed = { ...q, payeeScript };
    assert.equal(pay.checkDraft(profile, a, changed, state).canLock, false);
    assert.equal(
      pay.checkBeforePayment(profile, order(patch), changed, buyerContext)
        .canPay,
      false,
    );
  }
  assert.equal(
    pay.checkBeforePayment(profile, order(patch), q, {
      ...buyerContext,
      identityVerified: false,
    }).canPay,
    false,
  );
});
