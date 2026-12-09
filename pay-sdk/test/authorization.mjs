import { ccc } from "@ckb-ccc/core";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import * as pay from "../dist/index.js";
const { ckb, buyer_authorization: v } = JSON.parse(
  readFileSync("../build/spv/verification/vectors/cell-commitment-v0.json"),
);
const recipient = ccc.Script.fromBytes(
  "0x" + ckb.recipient_script_molecule_hex,
);
const point = ccc.OutPoint.from({
  txHash: "0x" + ckb.tx_hash_hex,
  index: ckb.output_index,
});
const terms = {
  version: 0,
  mode: 1,
  spvTypeHash: recipient.hash(),
  payerPkh: "0x" + v.payer_pkh_hex,
  payeeScript: "0x" + v.payee_script_hex,
  amount: BigInt(v.payment_sats),
  deadline: 1000,
  depth: 6,
  wait: 3600n,
  stall: 259200n,
  fallback: pay.ABS | 1700000000n,
  maxFee: 1000000n,
  refund: recipient,
};
const o = {
  cell: { outPoint: point },
  terms,
  blockHash: "0x" + ckb.creation_block_hash_hex,
};
const candidate = {
  raw: "0x" + v.signed_tx_hex,
  height: 988,
  previous: ["0x" + v.previous_tx_stripped_hex],
  recipient,
};
const m = pay.matchPayment(o, candidate);
const lines = [
  pay.encodeOrder(terms).slice(2),
  "00000000" +
    ccc.hexFrom(pay.proofCodec.encode({ ...m, proof: "0x1234" })).slice(2),
  ckb.recipient_script_molecule_hex,
];
test("A-01 A-02 A-03 verify the same recipient, signature, order and witness bytes as Rust", () => {
  assert.deepEqual(
    lines,
    readFileSync("test/authorization.hex", "utf8").trim().split("\n"),
  );
  assert.equal(m.payVout, v.pay_vout);
  assert.equal(
    m.authorization.signature,
    "0x" + v.der_signature_with_hashtype_hex,
  );
  assert.throws(() =>
    pay.matchPayment(o, { ...candidate, raw: "0x" + v.stripped_tx_hex }),
  );
  assert.throws(() =>
    pay.matchPayment(o, {
      ...candidate,
      recipient: ccc.Script.from({ ...recipient, args: "0x" }),
    }),
  );
  const instruction = pay.instruction(
    { ckbGenesis: recipient.hash(), bitcoinGenesis: "00" },
    o,
    { vout: v.pay_vout, recipient },
  );
  assert.ok(
    pay.restoreRecipient(JSON.parse(JSON.stringify(instruction))).eq(recipient),
  );
});
