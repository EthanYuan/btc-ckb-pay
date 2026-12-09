import { ccc, mol } from "@ckb-ccc/core";
import { sha256 } from "@noble/hashes/sha2.js";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { Address, Script } from "@scure/btc-signer";
import {
  ABS,
  HARD_CAP,
  ensure,
  goodSpore,
  lock,
  type Profile,
  type Code,
} from "./order.js";
import { persist, type Journal } from "./wallet.js";
import { networkOf } from "./bitcoin.js";

export type SwapConfig = Pick<
  Profile,
  "network" | "ckbGenesis" | "bitcoinGenesis"
> & { spore: Code; htlc: Code };
export type Role = "buyer" | "seller";
const hashOf = (v: ccc.Hex) => ccc.hexFrom(sha256(ccc.bytesFrom(v)));
const exact = (hex: ccc.Hex, length: number) =>
  typeof hex === "string" &&
  hex.length === 2 + length * 2 &&
  /^0x[a-f0-9]+$/.test(hex);
const pubkey = (priv: ccc.Hex) =>
  ccc.hexFrom(secp256k1.getPublicKey(ccc.bytesFrom(priv)));
export function party(role: Role) {
  const privateKey = ccc.hexFrom(secp256k1.utils.randomSecretKey()),
    publicKey = pubkey(privateKey);
  if (role === "seller") return { role, privateKey, publicKey };
  const secret = ccc.hexFrom(crypto.getRandomValues(new Uint8Array(32)));
  return { role, privateKey, publicKey, secret, hash: hashOf(secret) };
}
type TermsInput = {
  source: ccc.Cell;
  buyer: ccc.Script;
  amount: bigint;
  depth: number;
  start: number;
  maxFee: bigint;
  hash: ccc.Hex;
  buyerKey: ccc.Hex;
  sellerKey: ccc.Hex;
};
export type Agreement = {
  version: 0;
  ckb: ccc.Hex;
  bitcoin: string;
  type: ccc.Hex;
  dataHash: ccc.Hex;
  seller: ccc.Hex;
  buyer: ccc.Hex;
  amount: string;
  maxFee: string;
  hash: ccc.Hex;
  buyerKey: ccc.Hex;
  sellerKey: ccc.Hex;
  depth: number;
  confirmations: number;
  start: number;
  lockBy: number;
  ckbRefund: number;
  btcRefund: number;
};
export function agree(p: SwapConfig, a: TermsInput): Agreement {
  const { source, start } = a;
  ensure(
    goodSpore(source.cellOutput.type, source.outputData, p.spore),
    "unsupported Spore",
  );
  const order: Agreement = {
    version: 0,
    ckb: p.ckbGenesis,
    bitcoin: p.bitcoinGenesis,
    type: ccc.hexFrom(source.cellOutput.type!.toBytes()),
    dataHash: ccc.hashCkb(source.outputData),
    seller: ccc.hexFrom(source.cellOutput.lock.toBytes()),
    buyer: ccc.hexFrom(a.buyer.toBytes()),
    amount: String(a.amount),
    maxFee: String(a.maxFee),
    hash: a.hash,
    buyerKey: a.buyerKey,
    sellerKey: a.sellerKey,
    depth: a.depth,
    confirmations: 24,
    start,
    lockBy: start + 7200,
    ckbRefund: start + 28800,
    btcRefund: start + 57600,
  };
  validate(p, order);
  return order;
}
const fields: (keyof Agreement)[] = [
  "version",
  "ckb",
  "bitcoin",
  "type",
  "dataHash",
  "seller",
  "buyer",
  "amount",
  "maxFee",
  "hash",
  "buyerKey",
  "sellerKey",
  "depth",
  "confirmations",
  "start",
  "lockBy",
  "ckbRefund",
  "btcRefund",
];
export function agreementHash(o: Agreement) {
  ensure(
    Object.keys(o).length === fields.length &&
      fields.every((k) => Object.hasOwn(o, k)),
    "unknown agreement fields",
  );
  return ccc.hashCkb(
    new TextEncoder().encode(JSON.stringify(fields.map((k) => [k, o[k]]))),
  );
}
export function validate(p: SwapConfig, o: Agreement) {
  ensure(
    o.version === 0 &&
      o.ckb === p.ckbGenesis &&
      o.bitcoin === p.bitcoinGenesis &&
      exact(o.hash, 32) &&
      exact(o.dataHash, 32),
    "agreement network or hash mismatch",
  );
  ensure(
    Number.isSafeInteger(o.start) &&
      o.start >= 500000000 &&
      o.btcRefund <= 0xffffffff &&
      o.lockBy === o.start + 7200 &&
      o.ckbRefund === o.start + 28800 &&
      o.btcRefund === o.start + 57600,
    "invalid deadlines",
  );
  ensure(
    Number.isSafeInteger(o.depth) &&
      o.depth > 0 &&
      o.confirmations === 24 &&
      /^[1-9][0-9]*$/.test(o.amount) &&
      BigInt(o.amount) <= 2100000000000000n &&
      /^(0|[1-9][0-9]*)$/.test(o.maxFee) &&
      BigInt(o.maxFee) <= HARD_CAP,
    "invalid agreement limits",
  );
  ensure(
    o.buyerKey !== o.sellerKey &&
      [o.buyerKey, o.sellerKey].every(
        (k) =>
          exact(k, 33) && secp256k1.utils.isValidPublicKey(ccc.bytesFrom(k)),
      ),
    "invalid swap keys",
  );
  for (const v of [o.type, o.buyer, o.seller])
    ensure(
      ccc.hexFrom(ccc.Script.fromBytes(v).toBytes()) === v,
      "invalid CKB script",
    );
  const type = ccc.Script.fromBytes(o.type);
  ensure(
    type.codeHash === p.spore.codeHash && type.hashType === p.spore.hashType,
    "unregistered Spore type",
  );
}
export function checkSecret(
  o: Agreement,
  secret: ccc.Hex | undefined,
): asserts secret is ccc.Hex {
  ensure(
    secret && exact(secret, 32) && hashOf(secret) === o.hash,
    "invalid secret",
  );
}
export function fundingScript(o: Agreement) {
  const raw = Script.encode([
    "IF",
    "SIZE",
    32,
    "EQUALVERIFY",
    "SHA256",
    ccc.bytesFrom(o.hash),
    "EQUALVERIFY",
    ccc.bytesFrom(o.sellerKey),
    "CHECKSIG",
    "ELSE",
    o.btcRefund,
    "CHECKLOCKTIMEVERIFY",
    "DROP",
    ccc.bytesFrom(o.buyerKey),
    "CHECKSIG",
    "ENDIF",
  ]);
  return {
    witnessScript: ccc.hexFrom(raw),
    script: ccc.hexFrom(ccc.bytesConcat("0x0020", sha256(raw))),
  };
}
export const htlcCodec = mol.table({
  version: mol.Uint8,
  hash: mol.Byte32,
  refundSince: mol.Uint64,
  maxFee: mol.Uint64,
  recipient: ccc.Script,
  refund: ccc.Script,
});
export function swapLock(p: SwapConfig, o: Agreement) {
  validate(p, o);
  return lock(
    p.htlc,
    ccc.hexFrom(
      htlcCodec.encode({
        version: 0,
        hash: o.hash,
        refundSince: ABS | BigInt(o.ckbRefund),
        maxFee: BigInt(o.maxFee),
        recipient: ccc.Script.fromBytes(o.buyer),
        refund: ccc.Script.fromBytes(o.seller),
      }),
    ),
  );
}
export type Bundle = {
  deal: Agreement;
  role: Role;
  privateKey: ccc.Hex;
  secret?: ccc.Hex;
  witnessScript: ccc.Hex;
  disclosure: "notBroadcastHere" | "unknown" | "possiblyPublic";
  observedAt?: number;
  funding?: { txid: string; vout: number };
  deposit?: { txHash: ccc.Hex; index: string };
  verified?: ccc.Hex;
};
export function checkBundle(p: SwapConfig, b: Bundle, digest: ccc.Hex) {
  const o = b.deal;
  validate(p, o);
  ensure(
    agreementHash(o) === digest &&
      fundingScript(o).witnessScript === b.witnessScript,
    "wrong backup or order",
  );
  ensure(
    (b.role === "seller" || b.role === "buyer") &&
      exact(b.privateKey, 32) &&
      pubkey(b.privateKey) === (b.role === "buyer" ? o.buyerKey : o.sellerKey),
    "wrong dedicated key",
  );
  if (b.role === "buyer" || b.secret !== undefined) checkSecret(o, b.secret);
  if (b.observedAt !== undefined)
    ensure(
      Number.isSafeInteger(b.observedAt) && b.observedAt > 0,
      "invalid observation",
    );
}
export function newBundle(
  p: SwapConfig,
  deal: Agreement,
  side: ReturnType<typeof party>,
): Bundle {
  const b: Bundle = {
    role: side.role,
    deal,
    privateKey: side.privateKey,
    secret: side.secret,
    witnessScript: fundingScript(deal).witnessScript,
    disclosure: "notBroadcastHere",
  };
  checkBundle(p, b, agreementHash(deal));
  return b;
}
function key(digest: ccc.Hex, role: Role) {
  return "btc-ckb-swap/" + digest + "/" + role;
}
function read(
  p: SwapConfig,
  raw: string,
  digest: ccc.Hex,
  local: boolean,
): Bundle {
  const b: Bundle = JSON.parse(raw);
  checkBundle(p, b, digest);
  b.disclosure =
    b.observedAt !== undefined ||
    b.disclosure === "possiblyPublic" ||
    (b.role === "seller" && b.secret !== undefined)
      ? "possiblyPublic"
      : local && b.disclosure === "notBroadcastHere"
        ? "notBroadcastHere"
        : "unknown";
  b.verified = digest;
  return b;
}
export function importBundle(p: SwapConfig, raw: string, digest: ccc.Hex) {
  return read(p, raw, digest, false);
}
export function loadBundle(
  p: SwapConfig,
  digest: ccc.Hex,
  role: Role,
  vault: Journal,
) {
  const raw = vault.getItem(key(digest, role));
  ensure(raw, "missing local bundle");
  const b = read(p, raw, digest, true);
  ensure(b.role === role, "incorrect backup role");
  return b;
}
export function saveBundle(
  b: Bundle,
  changes: Partial<Bundle>,
  vault: Journal,
) {
  const digest = agreementHash(b.deal);
  ensure(b.verified === digest, "verify the backup first");
  const slot = key(digest, b.role);
  const raw = vault.getItem(slot);
  const prior: Bundle | undefined = raw ? JSON.parse(raw) : undefined;
  const next = { ...b, ...changes };
  // Never erase evidence learned on this device when an older bundle is restored.
  if (
    prior?.observedAt !== undefined ||
    prior?.disclosure === "possiblyPublic"
  ) {
    next.observedAt = prior.observedAt;
    next.disclosure = "possiblyPublic";
    if (prior.secret) {
      checkSecret(b.deal, prior.secret);
      next.secret = prior.secret;
    }
  }
  persist(vault, slot, next);
  Object.assign(b, next);
}
export function verifyBackup(
  p: SwapConfig,
  b: Bundle,
  backup: string,
  digest: ccc.Hex,
  vault: Journal,
) {
  const copy = importBundle(p, backup, digest);
  checkBundle(p, b, digest);
  ensure(
    copy.role === b.role &&
      copy.secret === b.secret &&
      copy.privateKey === b.privateKey,
    "backup mismatch",
  );
  const checked = { ...b, verified: digest };
  saveBundle(checked, {}, vault);
  Object.assign(b, checked);
}
export function fundingRequest(p: SwapConfig, b: Bundle, digest: ccc.Hex) {
  checkBundle(p, b, digest);
  ensure(b.verified === digest, "verify the backup first");
  const scripts = fundingScript(b.deal);
  return {
    ...scripts,
    amount: BigInt(b.deal.amount),
    address: Address(networkOf(p)).encode({
      type: "wsh",
      hash: sha256(ccc.bytesFrom(scripts.witnessScript)),
    }),
  };
}
