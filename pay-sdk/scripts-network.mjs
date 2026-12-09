import { readFileSync } from "node:fs";
import { networkClient, Esplora, networks } from "./dist/index.js";
import { resolve, dirname } from "node:path";
import { connectProfile } from "./dist/index.js";
const path = process.argv[2],
  nodes = JSON.parse(readFileSync(path));
const profile = connectProfile(
  JSON.parse(readFileSync(resolve(dirname(path), nodes.manifest))),
  nodes,
);
const client = networkClient(profile);
const bitcoin = new Esplora(profile);
await networks(profile, client, bitcoin);
console.log(profile.network, {
  ckbTip: String((await client.getTipHeader()).number),
  bitcoinTip: await bitcoin.height(),
  configured: !!profile.deployment,
});
