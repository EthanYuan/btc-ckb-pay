import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import * as pay from "../dist/index.js";
const read = (path) => JSON.parse(readFileSync("../" + path));
test("D-59 two chain identities separate the same outpoint, with no network fallback", () => {
  const keys = new Set();
  for (const name of ["testnet", "testnet4", "mainnet"]) {
    const nodes = read("config/pay." + name + ".json"),
      manifest = read("deployments/" + name + ".json");
    const p = pay.connectProfile(manifest, nodes);
    assert.equal(p.deployment, null);
    assert.equal(p.ckbRpc, nodes.ckbRpc);
    assert.ok(!("ckbRpc" in manifest));
    const key = pay.paymentKey({
      ckbNetwork: p.ckbGenesis,
      bitcoinGenesis: p.bitcoinGenesis,
      order: { tx_hash: "x", index: "0x0" },
    });
    assert.ok(!keys.has(key));
    keys.add(key);
    for (const bad of [
      { network: "wrong" },
      { schemaVersion: 2 },
      { confirmations: 23 },
      { bitcoinGenesis: "bad" },
      { ckbRpc: "file:///bad" },
    ])
      assert.throws(() => pay.connectProfile({ ...manifest, ...bad }, nodes));
    assert.throws(() =>
      pay.connectProfile(manifest, { ...nodes, ckbRpc: "file:///bad" }),
    );
  }
});
