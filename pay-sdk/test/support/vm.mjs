process.on("uncaughtException", (error) => {
  console.error(error.stack);
  process.exit(1);
});
// Called by the CKB-VM test. Print only public transaction material.
import { ccc } from "@ckb-ccc/core";
import { packRawSporeData } from "@ckb-ccc/spore/advanced";
import { proofCodec, parseBitcoin } from "@ckb-ccc/bitcoin";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { Transaction } from "@scure/btc-signer";
import * as pay from "@btc-ckb/pay";

const [, , kind, headerHex, instanceHex] = process.argv;
const instance = ccc.Script.fromBytes(ccc.bytesFrom("0x" + instanceHex));
const hex = (n) => ccc.hexFrom(new Uint8Array(32).fill(n));
const code = (n) => ({
  codeHash: hex(n),
  hashType: "data2",
  cellDep: { out_point: { tx_hash: hex(n), index: "0x0" }, dep_type: "code" },
});
const d = {
  version: 0,
  publicSales: true,
  order: code(1),
  omni: code(2),
  spore: code(3),
  spv: {
    typeHash: instance.hash(),
    proofRpc: "https://proof.invalid",
    script: {
      code_hash: instance.codeHash,
      hash_type: instance.hashType,
      args: instance.args,
    },
  },
};
const p = {
  network: "Testnet3",
  ckbGenesis: hex(8),
  bitcoinGenesis: hex(9).slice(2),
  deployment: d,
  previous: [],
  policy: { minimumDepth: 1, maxFeeShannons: "1000000" },
};
function party(amount) {
  const key = secp256k1.utils.randomSecretKey();
  const pkh = ccc
    .hexFrom(ccc.btcEcdsaPublicKeyHash(secp256k1.getPublicKey(key)))
    .slice(2);
  const lock = pay.lock(d.omni, "0x04" + pkh + "00");
  const tx = new Transaction();
  tx.addInput({ txid: hex(5).slice(2), index: 0 });
  tx.addOutput({ amount, script: ccc.bytesFrom("0x0014" + pkh) });
  const coin = { previousTx: ccc.hexFrom(tx.unsignedTx), vout: 0 };
  return { key, lock, coin };
}
const seller = party(10000n),
  buyer = party(250000n);
const source = ccc.Cell.from({
  outPoint: { txHash: hex(1), index: 1 },
  cellOutput: {
    lock: seller.lock,
    type: pay.lock(d.spore, hex(3)),
    capacity: 90000000000n,
  },
  outputData: ccc.hexFrom(
    packRawSporeData({ contentType: "text/plain", content: "0x01" }),
  ),
});
const sale = { seller: seller.lock, anchor: seller.coin, price: 200000n };
const tx = pay.lockListing(p, source, sale, 1, 1000n);
const outPoint = ccc.OutPoint.from({ txHash: tx.hash(), index: 0 }),
  blockHash = "0x" + headerHex;
const cell = ccc.Cell.from({ ...tx.getOutput(0), outPoint });
function sign(psbt, who, index, flag) {
  const t = Transaction.fromPSBT(ccc.bytesFrom(psbt), {
    allowUnknownOutputs: true,
  });
  t.signIdx(who.key, index, [flag]);
  if (flag === 131) return ccc.hexFrom(t.toPSBT());
  t.finalize();
  return ccc.hexFrom(t.extract());
}
const raw =
  kind === "cancel"
    ? sign(pay.cancellationTemplate(sale, 500n), seller, 0, 1)
    : sign(
        pay.purchaseTemplate(
          sale,
          { outPoint, blockHash },
          sign(pay.sellerTemplate(sale), seller, 0, 131),
          buyer.coin,
          buyer.lock,
          500n,
        ),
        buyer,
        1,
        1,
      );
const records = new Map(
  [raw, seller.coin.previousTx, buyer.coin.previousTx].map((s) => [
    parseBitcoin(s).txid,
    s,
  ]),
);
const proof = ccc.hexFrom(
  proofCodec.encode({
    height: 2017,
    index: 1,
    transactionProof: "0x01",
    headers: [],
  }),
);
const btc = {
  raw: async (id) => records.get(id),
  status: async () => 2017,
  hash: async () => p.bitcoinGenesis,
  height: async () => 2018,
  position: async () => 1,
  outspend: async () => parseBitcoin(raw).txid,
  send: async () =>
    Response.json({
      id: 1,
      result: { spv_client: { tx_hash: hex(4), index: "0x1" }, proof },
    }),
};
const client = {
  getTransactionNoCache: async () => ({
    transaction: tx,
    status: "committed",
    blockNumber: 1n,
    blockHash,
  }),
  getHeaderByNumberNoCache: async (n) => ({
    number: BigInt(n),
    hash: n === 0 ? p.ckbGenesis : blockHash,
    timestamp: 1000n,
  }),
  getTipHeader: async () => ({ number: 30n }),
  getCellLiveNoCache: async (point) =>
    point.eq(outPoint)
      ? cell
      : {
          cellOutput: { type: instance },
          outputData: ccc.hexFrom(
            ccc.bytesConcat(
              [1],
              hex(4),
              ccc.numToBytes(2016, 4),
              ccc.numToBytes(2018, 4),
              new Uint8Array(72),
            ),
          ),
        },
  estimateCycles: async () => 1n,
};
const settlement = await pay.prepareListingSettlement(
  p,
  client,
  btc,
  outPoint,
  1000n,
);
for (const value of [
  ccc.hexFrom(outPoint.toBytes()),
  cell.cellOutput.lock.args,
  settlement.getWitnessArgs(0).lock,
  ccc.hexFrom(settlement.outputs[0].lock.toBytes()),
]) {
  console.log(value);
}
