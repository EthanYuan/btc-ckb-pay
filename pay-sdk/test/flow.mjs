// Public API integration example. The chains and proof service below are in-memory fixtures.
// The CCC signer, CKB serialization, P2WPKH signatures and PSBT finalization are real.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ccc } from "@ckb-ccc/core";
import { packRawSporeData } from "@ckb-ccc/spore/advanced";
import { Address, TEST_NETWORK, Transaction } from "@scure/btc-signer";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { proofCodec as spvProof, parseBitcoin } from "@ckb-ccc/bitcoin";
import * as pay from "@btc-ckb/pay";

const hex = (n, len = 32) => ccc.hexFrom(new Uint8Array(len).fill(n));
const code = (n) => ({
  codeHash: hex(n),
  hashType: "data2",
  cellDep: { out_point: { tx_hash: hex(n), index: "0x0" }, dep_type: "code" },
});
const script = (n, args = "0x") => ccc.Script.from({ ...code(n), args });
const type = script(7),
  now = 1700000000;
const manifest = JSON.parse(readFileSync("../deployments/testnet.json"));
manifest.deployment = {
  version: 0,
  omni: code(1),
  order: code(2),
  spore: code(3),
  spv: {
    script: {
      code_hash: type.codeHash,
      hash_type: type.hashType,
      args: type.args,
    },
    typeHash: type.hash(),
  },
};
const p = pay.connectProfile(manifest, {
  ...JSON.parse(readFileSync("../config/pay.testnet.json")),
  proofs: { [type.hash()]: "https://proof.invalid" },
});
function fixture(independent = false) {
  const cells = new Map(),
    spent = new Map(),
    transactions = new Map(),
    memory = new Map();
  const k = (point) => ccc.hexFrom(ccc.OutPoint.from(point).toBytes());
  function remember(cell) {
    cells.set(k(cell.outPoint), cell);
    return cell;
  }
  function commit(tx) {
    const hash = tx.hash();
    for (const input of tx.inputs) spent.set(k(input.previousOutput), hash);
    for (const [index, output] of tx.outputs.entries())
      remember(
        ccc.Cell.from({
          outPoint: { txHash: hash, index },
          cellOutput: output,
          outputData: tx.outputsData[index],
        }),
      );
    transactions.set(hash, ccc.Transaction.fromBytes(tx.toBytes()));
    return hash;
  }
  const dep = { lock: script(6), type, capacity: 90000000000n };
  const update = commit(
    ccc.Transaction.from({
      outputs: [dep, dep],
      outputsData: [
        "0x01",
        ccc.hexFrom(
          ccc.bytesConcat(
            [1],
            hex(9),
            ccc.numToBytes(1, 4),
            ccc.numToBytes(900, 4),
            new Uint8Array(72),
          ),
        ),
      ],
    }),
  );
  const ckb = {
    addressPrefix: "ckt",
    getKnownScript: async () => ({ ...code(12), cellDeps: [] }),
    getCellDeps: async () => [pay.dep(code(1))],
    getTipHeader: async () => ({
      number: 123n,
      timestamp: BigInt(now) * 1000n,
    }),
    getHeaderByNumberNoCache: async (n) => ({
      hash: n === 0 ? p.ckbGenesis : hex(11),
      number: BigInt(n),
      timestamp: BigInt(now) * 1000n,
    }),
    getTransactionNoCache: async (hash) => ({
      transaction: independent
        ? ccc.Transaction.fromBytes(transactions.get(hash).toBytes())
        : transactions.get(hash),
      status: "committed",
      blockHash: hex(11),
      blockNumber: 100n,
    }),
    getCell: async (point) => cells.get(k(point)),
    getCellLiveNoCache: async (point) =>
      spent.has(k(point)) ? undefined : cells.get(k(point)),
    async *findCellsByType(s) {
      for (const cell of cells.values())
        if (cell.cellOutput.type?.eq(s)) yield cell;
    },
    async *findTransactionsByLock(s) {
      for (const [id, txHash] of spent)
        if (cells.get(id)?.cellOutput.lock.eq(s))
          yield { txHash, isInput: true };
    },
    estimateCycles: async () => 1n,
    sendTransaction: async (tx) => commit(tx),
  };
  let payment, previous;
  class Wallet extends ccc.SignerBtc {
    key = secp256k1.utils.randomSecretKey();
    pk = secp256k1.getPublicKey(this.key);
    pkh = ccc.hexFrom(ccc.btcEcdsaPublicKeyHash(this.pk));
    lock = script(1, "0x04" + this.pkh.slice(2) + "00");
    btcScript = "0x0014" + this.pkh.slice(2);
    async getBtcAccount() {
      return Address(TEST_NETWORK).encode({
        type: "wpkh",
        hash: ccc.bytesFrom(this.pkh),
      });
    }
    async getBtcPublicKey() {
      return this.pk;
    }
    async getAddressObjs() {
      return [{ script: this.lock }];
    }
    async *findCells() {
      for (const [id, cell] of cells)
        if (
          !spent.has(id) &&
          !cell.cellOutput.type &&
          cell.cellOutput.lock.eq(this.lock)
        )
          yield cell;
    }
    async signMessageRaw(message) {
      const sig = secp256k1.sign(ccc.messageHashBtcEcdsa(message), this.key, {
        prehash: false,
        format: "recovered",
      });
      sig[0] += 31;
      return Buffer.from(sig).toString("base64");
    }
    async signPsbt(raw) {
      const tx = Transaction.fromPSBT(ccc.bytesFrom(raw), {
        allowUnknownOutputs: true,
      });
      tx.sign(this.key);
      tx.finalize();
      return ccc.hexFrom(tx.toPSBT());
    }
    async broadcastPsbt(signed) {
      const tx = Transaction.fromPSBT(ccc.bytesFrom(signed), {
        allowUnknownOutputs: true,
      });
      payment = ccc.hexFrom(tx.extract());
      return "0x" + tx.id;
    }
  }
  const buyer = new Wallet(ckb);
  const key = secp256k1.utils.randomSecretKey();
  const seller = independent
    ? new ccc.SignerCkbPrivateKey(ckb, key)
    : new Wallet(ckb);
  if (independent) {
    seller.lock = script(12, ccc.hashCkb(secp256k1.getPublicKey(key)).slice(0, 42));
    seller.findCells = Wallet.prototype.findCells;
    seller.btcScript = "0x0014" + "ce".repeat(20);
  }
  remember(
    ccc.Cell.from({
      outPoint: { txHash: hex(10), index: 0 },
      cellOutput: { lock: seller.lock, capacity: 170000000000n },
      outputData: "0x",
    }),
  );
  const source = remember(
    ccc.Cell.from({
      outPoint: { txHash: hex(22), index: 2 },
      cellOutput: {
        lock: seller.lock,
        capacity: 23000000000n,
        type: script(3, hex(42)),
      },
      outputData: ccc.hexFrom(
        packRawSporeData({ contentType: "text/plain", content: "0x01" }),
      ),
    }),
  );
  const coin = new Transaction();
  coin.addInput({ txid: hex(7).slice(2), index: 0 });
  coin.addOutput({ amount: 230000n, script: ccc.bytesFrom(buyer.btcScript) });
  previous = ccc.hexFrom(coin.unsignedTx);
  const btc = new pay.Esplora(p, async (url, options) => {
    assert.equal(url, "https://proof.invalid");
    const { params } = JSON.parse(options.body);
    const proof = ccc.hexFrom(
      spvProof.encode({
        height: 894,
        index: params[1],
        transactionProof: "0x12",
        headers: [],
      }),
    );
    return Response.json({
      jsonrpc: "2.0",
      id: 1,
      result: { spv_client: { tx_hash: update, index: "0x1" }, proof },
    });
  });
  btc.hash = async (n) => (n === 0 ? p.bitcoinGenesis : hex(9).slice(2));
  btc.height = async () => 901;
  btc.coinbase = async () => hex(8).slice(2);
  btc.raw = async (id) =>
    id === parseBitcoin(previous).txid ? previous : payment;
  btc.outspend = async () => payment && parseBitcoin(payment).txid;
  btc.status = async () => 894;
  btc.position = async () => 1;
  btc.transactions = async function* () {
    if (payment)
      yield {
        txid: parseBitcoin(payment).txid,
        vout: [{ scriptpubkey: seller.btcScript.slice(2), value: 200000 }],
      };
  };
  const storage = {
    getItem: (k) => memory.get(k) ?? null,
    setItem: (k, s) => memory.set(k, s),
  };
  return {
    seller,
    buyer,
    ckb,
    btc,
    storage,
    source,
    funds: [{ previousTx: previous, vout: 0 }],
  };
}

for (const kind of ["request", "ckb", "spore", "chosen", "independent"])
  test("D-01 D-02 D-05 A-01 public SDK flow: " + kind, async () => {
    const independent = kind === "independent";
    const { seller, buyer, ckb, btc, storage, source, funds } =
      fixture(independent);
    const profile = independent
      ? { ...p, deployment: { ...p.deployment, omni: undefined } }
      : p;
    const session = {
      profile,
      btc,
      walletGenesis: async () => p.bitcoinGenesis,
    };
    const request = kind === "request",
      spore = kind === "spore" || independent,
      chosen = kind === "chosen";
    const draft = {
      capacity: 90000000000n,
      data: spore ? source.outputData : "0x",
      type: spore ? source.cellOutput.type : undefined,
      terms: {
        version: 0,
        mode: chosen ? 1 : 0,
        spvTypeHash: type.hash(),
        payerPkh: request ? pay.ZERO : buyer.pkh,
        payeeScript: seller.btcScript,
        amount: 200000n,
        deadline: 1000,
        depth: 6,
        wait: 3600n,
        stall: 259200n,
        fallback: pay.ABS | BigInt(now + 2592000),
        maxFee: 1000000n,
        recipient: request ? seller.lock : chosen ? undefined : buyer.lock,
        refund: seller.lock,
      },
    };
    const quote = {
      kind: chosen ? "ckb" : independent ? "spore" : kind,
      payeeScript: independent ? seller.btcScript : undefined,
      amount: 200000n,
      seller: seller.lock,
      memo: "0x",
      buyer: buyer.lock,
      payerPkh: buyer.pkh,
      minCapacity: 89000000000n,
      type: draft.type,
      data: draft.data,
    };
    const lock = await pay.prepareOrder(
      independent
        ? { profile, btc, signer: seller }
        : { ...session, signer: seller },
      draft,
      quote,
      spore ? source : undefined,
      1000n,
    );
    const point = { txHash: await pay.submit(ckb, lock), index: 0 };
    const input = {
      ...session,
      signer: buyer,
      quote,
      point,
      funds,
      storage,
      fee: 500n,
      confirmed: false,
    };
    if (independent) {
      // A matching BTC output cannot replace authorization by the CKB seller.
      const getCell = ckb.getCell;
      ckb.getCell = async (point) => {
        const cell = await getCell(point);
        if (!cell?.cellOutput.lock.eq(seller.lock)) return cell;
        return ccc.Cell.from({
          ...cell,
          cellOutput: { ...cell.cellOutput, lock: buyer.lock },
        });
      };
      const detached = await pay.reviewPayment({ ...input, confirmed: true });
      assert.equal(detached.context.identityVerified, false);
      assert.equal(detached.checks.canPay, false);
      ckb.getCell = getCell;
    }
    const review = await pay.reviewPayment(input);
    assert.deepEqual(
      review.checks.results
        .filter((c) => c.outcome === "fail")
        .map((c) => c.id),
      ["check-10"],
    );
    const record = await pay.pay({ ...input, confirmed: true });
    const restored = await pay.recover(p, ckb, btc, point, storage);
    assert.equal(restored.existing.txid, record.txid);
    assert.equal(restored.needsReconciliation, false);
    const delivery = await pay.prepareDelivery(
      p,
      ckb,
      btc,
      point,
      record.txid,
      10000n,
      pay.restoreRecipient(restored.saved.instruction),
    );
    assert.equal(delivery.inputs.length, 1);
    const txHash = await pay.submit(ckb, delivery);
    const receipt = await pay.receipt(ckb, restored.order);
    assert.equal(receipt.result, request ? "receipt" : "delivered");
    assert.equal(receipt.btcTxid, record.txid);
    const received = await ckb.getCellLiveNoCache({ txHash, index: 0 });
    assert.ok(received.cellOutput.lock.eq(request ? seller.lock : buyer.lock));
    if (spore) assert.equal(received.outputData, source.outputData);
    if (kind === "ckb") {
      const spend = ccc.Transaction.from({
        outputs: [
          { capacity: received.cellOutput.capacity - 5000n, lock: seller.lock },
        ],
      });
      spend.addInput(received);
      const signed = await buyer.signTransaction(spend);
      assert.ok(
        await pay.verifySeller(
          p.deployment,
          buyer.lock,
          buyer.btcScript,
          signed,
          ckb,
        ),
      );
      assert.equal(signed.inputs.length, 1);
      assert.equal(signed.inputs[0].previousOutput.txHash, txHash);
    }
  });
test("browser fetch is invoked without a foreign receiver", async () => {
  const { Esplora } = await import("../dist/index.js");
  const old = globalThis.fetch;
  try {
    globalThis.fetch = async function () {
      assert.equal(this, undefined);
      return new Response("101");
    };
    assert.equal(
      await new Esplora({ bitcoinApi: "https://test.invalid" }).height(),
      101,
    );
  } finally {
    globalThis.fetch = old;
  }
});

import { settlementTests } from "./support/settlement.mjs";
settlementTests(p, fixture);

import { offerTests } from "./support/offer.mjs";
offerTests(p, fixture);

import { executionTests } from "./support/execution.mjs";
executionTests(p, fixture);

import { competitionTests } from "./support/competition.mjs";
competitionTests(p, fixture);
