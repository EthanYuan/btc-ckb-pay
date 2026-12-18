import { ccc, mol } from "@ckb-ccc/core";
import {
  assembleTransferSporeAction,
  injectCobuild,
  unpackToRawSporeData,
} from "@ckb-ccc/spore/advanced";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { type Reference } from "@ckb-ccc/bitcoin";
export const ABS = 1n << 62n,
  MASK = (1n << 56n) - 1n,
  HARD_CAP = 100000000n,
  ZERO = ccc.hexFrom(new Uint8Array(20));
const byte20 = ccc.Codec.from<ccc.HexLike, ccc.Hex>({
  byteLength: 20,
  encode: (v) => ccc.bytesFrom(v),
  decode: (b) => ccc.hexFrom(b),
});
export const orderCodec = mol.table({
  version: mol.Uint8,
  mode: mol.Uint8,
  spvTypeHash: mol.Byte32,
  payerPkh: byte20,
  payeeScript: mol.Bytes,
  amount: mol.Uint64,
  deadline: mol.Uint32,
  depth: mol.Uint8,
  wait: mol.Uint64,
  stall: mol.Uint64,
  fallback: mol.Uint64,
  maxFee: mol.Uint64,
  recipient: ccc.ScriptOpt,
  refund: ccc.Script,
});
export const authCodec = mol.table({
  recipient: ccc.Script,
  pubkey: mol.Bytes,
  signature: mol.Bytes,
});
export const proofCodec = mol.table({
  btcTx: mol.Bytes,
  proof: mol.Bytes,
  payVout: mol.Uint32,
  authVin: mol.Uint32,
  previous: mol.BytesOpt,
  authorization: mol.option(authCodec),
});
export const EXIT = "0x0100000004000000" as const;
export type Terms = ReturnType<typeof orderCodec.decode>;
export type Code = {
  codeHash: ccc.Hex;
  hashType: ccc.HashType;
  cellDep: {
    out_point: { tx_hash: ccc.Hex; index: string };
    dep_type: "code" | "dep_group";
  };
};
export type Deployment = {
  publicSales?: boolean;
  version: number;
  order: Code;
  omni?: Code;
  htlc?: Code;
  spore?: Code;
  xudt?: Code;
  spv: {
    typeHash: ccc.Hex;
    proofRpc: string;
    script: { code_hash: ccc.Hex; hash_type: ccc.HashType; args: ccc.Hex };
  };
};
export type Policy = {
  minimumDepth: number;
  minimumWait: number;
  minimumStall: number;
  paymentMargin: number;
  maxFeeShannons: string;
  proofReserveBytes: number;
};
export type Profile = {
  network: string;
  ckbGenesis: ccc.Hex;
  bitcoinGenesis: string;
  ckbRpc: string;
  bitcoinApi: string;
  confirmations: number;
  deployment: Deployment | null;
  previous: Deployment[];
  policy?: Policy;
};
export const ensure: (ok: unknown, error: string) => asserts ok = (
  ok,
  error,
) => {
  if (!ok) throw Error(error);
};
export function codeMatches(s: ccc.Script | undefined, code: Code | undefined) {
  return (
    !!s &&
    !!code &&
    s.codeHash === code.codeHash &&
    s.hashType === code.hashType
  );
}
export function dep(c: Code) {
  const p = c.cellDep.out_point;
  return ccc.CellDep.from({
    outPoint: { txHash: p.tx_hash, index: p.index },
    depType: c.cellDep.dep_type === "code" ? "code" : "depGroup",
  });
}
export function lock(code: Code, args: ccc.Hex) {
  return ccc.Script.from({
    codeHash: code.codeHash,
    hashType: code.hashType,
    args,
  });
}
export function scriptOf(d: Deployment) {
  const s = d.spv.script;
  return ccc.Script.from({
    codeHash: s.code_hash,
    hashType: s.hash_type,
    args: s.args,
  });
}
export function policy(p: Profile) {
  return (
    p.policy ?? {
      minimumDepth: 6,
      minimumWait: 3600,
      minimumStall: 259200,
      paymentMargin: 15,
      maxFeeShannons: "100000000",
      proofReserveBytes: 12000,
    }
  );
}
export function encodeOrder(t: Terms): ccc.Hex {
  return ccc.hexFrom(orderCodec.encode(t));
}
export function readOrder(p: Profile, cell: ccc.Cell, blockHash: ccc.Hex) {
  const actual = cell.cellOutput.lock,
    t = orderCodec.decode(actual.args);
  ensure(encodeOrder(t) === actual.args, "noncanonical order");
  const candidates = [p.deployment, ...p.previous].filter(
    (d): d is Deployment =>
      !!d &&
      d.version === 0 &&
      codeMatches(actual, d.order) &&
      d.spv.typeHash === t.spvTypeHash &&
      scriptOf(d).hash() === t.spvTypeHash,
  );
  ensure(candidates.length === 1, "unknown or ambiguous deployment");
  return { cell, blockHash, terms: t, deployment: candidates[0]! };
}
export type Order = ReturnType<typeof readOrder>;
export type Live = Order & {
  createdAt: number;
  confirmations: number;
  live: boolean;
};
export type Draft = {
  terms: Terms;
  capacity: bigint;
  type?: ccc.Script;
  data: ccc.Hex;
};
export type Quote = {
  amount: bigint;
  seller: ccc.Script;
  /** Independently confirmed BTC destination. Omit for same-key verification. */ payeeScript?: ccc.Hex;
} & (
  | { kind: "request"; memo: ccc.Hex }
  | ({ buyer: ccc.Script; payerPkh: ccc.Hex } & (
      | { kind: "spore"; type: ccc.Script; data: ccc.Hex }
      | { kind: "ckb"; minCapacity: bigint }
      | { kind: "xudt"; type: ccc.Script; quantity: bigint }
    ))
);
export type Wallet = {
  ckbGenesis: ccc.Hex;
  walletGenesis: string;
  bitcoinGenesis: string;
  script: ccc.Hex;
  publicKey: ccc.Hex;
  pkh: ccc.Hex;
};
export type Health = {
  instance: ccc.Hex;
  tip: number;
  bitcoinHeight: number;
  infoMs: number;
  hash: string;
  bitcoinHash: string;
  probeInstance: ccc.Hex;
};
export type State = { now: number; wallet: Wallet; health: Health };
export type Context = State & {
  identityVerified: boolean;
  history: "confirmed" | "unconfirmed" | "clear";
  pending: boolean;
  confirmed: boolean;
  inputsVerified: boolean;
  deliveryBytes: number;
};
export const realTime = (v: bigint) => Number(v & MASK);
export function reference(o: Order): Reference {
  return { outPoint: o.cell.outPoint, blockHash: o.blockHash };
}
function validTerms(d: Deployment, t: Terms) {
  return (
    t.version === 0 &&
    d.version === 0 &&
    d.spv.typeHash === t.spvTypeHash &&
    scriptOf(d).hash() === t.spvTypeHash &&
    ((t.mode === 0 && !!t.recipient) ||
      (t.mode === 1 && !t.recipient && t.payerPkh !== ZERO))
  );
}
function validPolicy(p: Profile, t: Terms) {
  const cfg = policy(p);
  return (
    t.maxFee <= HARD_CAP &&
    t.maxFee <= BigInt(cfg.maxFeeShannons) &&
    t.depth >= cfg.minimumDepth &&
    t.depth > 0 &&
    t.wait >= BigInt(cfg.minimumWait) &&
    t.wait > 0n &&
    t.stall >= BigInt(cfg.minimumStall) &&
    t.stall >= t.wait &&
    t.deadline + t.depth <= 0xffffffff
  );
}
function deadline(
  p: Profile,
  t: Terms,
  s: Pick<State, "now" | "health">,
  created: number,
  days: number,
) {
  const f = realTime(t.fallback);
  return (
    (t.fallback & ~MASK) === ABS &&
    f >= s.now + days * 86400 &&
    f <= created + 90 * 86400 &&
    t.deadline - s.health.bitcoinHeight >= policy(p).paymentMargin
  );
}
export function validateNetwork(
  p: Profile,
  w: Pick<Wallet, "ckbGenesis" | "bitcoinGenesis" | "walletGenesis">,
) {
  return (
    w.ckbGenesis === p.ckbGenesis &&
    w.walletGenesis === p.bitcoinGenesis &&
    w.bitcoinGenesis === p.bitcoinGenesis
  );
}
export function healthy(d: Deployment, h: Health, now: number) {
  return (
    h.instance === d.spv.typeHash &&
    h.probeInstance === h.instance &&
    h.tip <= h.bitcoinHeight &&
    h.bitcoinHeight - h.tip <= 6 &&
    h.hash === h.bitcoinHash &&
    /^[a-f\d]{64}$/.test(h.hash) &&
    now * 1000 - h.infoMs <= 7200000 &&
    h.infoMs <= now * 1000 + 15000
  );
}
export function goodSpore(
  ty: ccc.Script | undefined,
  data: ccc.Hex,
  spore?: Code,
) {
  try {
    return (
      codeMatches(ty, spore) &&
      ty!.args.length === 66 &&
      !/mutant\s*\[\s*\]/i.test(unpackToRawSporeData(data).contentType)
    );
  } catch {
    return false;
  }
}
function goods(
  d: Deployment,
  q: Quote,
  type: ccc.Script | undefined,
  data: ccc.Hex,
) {
  switch (q.kind) {
    case "request":
      return !type && data === q.memo;
    case "ckb":
      return !type;
    case "spore":
      return (
        !!type?.eq(q.type) && data === q.data && goodSpore(type, data, d.spore)
      );
    case "xudt": {
      if (!type?.eq(q.type) || !codeMatches(type, d.xudt)) return false;
      const a = ccc.bytesFrom(type.args),
        b = ccc.bytesFrom(data);
      return (
        (a.length === 32 ||
          (a.length >= 36 &&
            (mol.Uint32.decode(a.slice(32, 36)) & 0x1fffffff) === 0)) &&
        b.length >= 16 &&
        q.quantity > 0n &&
        mol.Uint128.decode(b.slice(0, 16)) >= q.quantity
      );
    }
    default:
      return false;
  }
}
function parties(t: Terms, q: Quote) {
  if (!t.refund.eq(q.seller)) return false;
  return q.kind === "request"
    ? t.mode === 0 && t.payerPkh === ZERO && !!t.recipient?.eq(q.seller)
    : q.payerPkh !== ZERO &&
        t.payerPkh === q.payerPkh &&
        (t.mode === 1 ? !t.recipient : !!t.recipient?.eq(q.buyer));
}
function price(t: Terms, q: Quote, cap: bigint) {
  return (
    t.amount === q.amount &&
    q.amount > 0n &&
    q.amount <= 2100000000000000n &&
    (q.kind !== "ckb" ||
      cap - (t.maxFee < HARD_CAP ? t.maxFee : HARD_CAP) >= q.minCapacity)
  );
}
export function omni(d: Deployment, seller: ccc.Script, payee: ccc.Hex) {
  const args = seller.args;
  return (
    codeMatches(seller, d.omni) &&
    args.length === 46 &&
    args.startsWith("0x04") &&
    args.endsWith("00") &&
    payee === "0x0014" + args.slice(4, -2)
  );
}
function results(prefix: string, checks: (boolean | null)[]) {
  return checks.map((ok, i) => ({
    id: prefix + "-" + (i + 1),
    outcome: ok === null ? "notApplicable" : ok ? "pass" : "fail",
  }));
}
export function draftOutput(d: Deployment, a: Draft) {
  return ccc.CellOutput.from({
    lock: lock(d.order, encodeOrder(a.terms)),
    type: a.type,
    capacity: a.capacity,
  });
}
// Restrict independent addresses to standard spendable payment script templates.
function matchesPayee(d: Deployment, q: Quote, actual: ccc.Hex) {
  if (q.payeeScript === undefined) return omni(d, q.seller, actual);
  return (
    actual === q.payeeScript &&
    /^0x(0014[0-9a-f]{40}|(0020|5120)[0-9a-f]{64}|76a914[0-9a-f]{40}88ac|a914[0-9a-f]{40}87)$/.test(
      actual,
    )
  );
}
type SellerState = Pick<State, "now" | "health"> & {
  wallet: Wallet | Pick<Wallet, "ckbGenesis" | "bitcoinGenesis">;
};
export function checkDraft(p: Profile, a: Draft, q: Quote, s: SellerState) {
  const d = p.deployment;
  ensure(d, "unconfigured");
  const t = a.terms,
    w = s.wallet,
    output = draftOutput(d, a),
    n = ccc.bytesFrom(a.data).length;
  const key = "publicKey" in w ? ccc.bytesFrom(w.publicKey) : undefined;
  const r = results("seller", [
    validTerms(d, t) &&
      healthy(d, s.health, s.now) &&
      encodeOrder(orderCodec.decode(output.lock.args)) === output.lock.args,
    matchesPayee(d, q, t.payeeScript) &&
      (q.payeeScript !== undefined ||
        (!!key &&
          "script" in w &&
          w.script === t.payeeScript &&
          key.length === 33 &&
          secp256k1.utils.isValidPublicKey(key) &&
          ccc.hexFrom(ccc.btcEcdsaPublicKeyHash(key)) ===
            t.payeeScript.replace("0x0014", "0x"))),
    parties(t, q),
    validPolicy(p, t) && deadline(p, t, s, s.now, 14),
    goods(d, q, a.type, a.data) &&
      a.capacity >= BigInt(output.occupiedSize + n) * 100000000n,
    price(t, q, a.capacity) &&
      ("walletGenesis" in w
        ? validateNetwork(p, w)
        : q.payeeScript !== undefined &&
          w.ckbGenesis === p.ckbGenesis &&
          w.bitcoinGenesis === p.bitcoinGenesis),
    output.toBytes().length + n + 4 <= 480000,
  ]);
  return {
    subject: q.kind,
    results: r,
    canLock: r.every((i) => i.outcome === "pass"),
  };
}
export function checkBeforePayment(p: Profile, o: Live, q: Quote, s: Context) {
  const d = p.deployment;
  ensure(d, "unconfigured");
  const t = o.terms,
    c = o.cell.cellOutput;
  const r = results("check", [
    o.live && o.confirmations >= Math.max(24, p.confirmations),
    codeMatches(c.lock, d.order) &&
      validTerms(d, t) &&
      encodeOrder(t) === c.lock.args,
    goods(d, q, c.type, o.cell.outputData),
    s.identityVerified && matchesPayee(d, q, t.payeeScript),
    parties(t, q),
    q.kind === "request" ? null : s.wallet.pkh === t.payerPkh,
    deadline(p, t, s, o.createdAt, 7),
    s.history === "clear",
    validPolicy(p, t) && t.spvTypeHash === d.spv.typeHash,
    s.confirmed,
    !s.pending,
    price(t, q, c.capacity),
    validateNetwork(p, s.wallet) && s.inputsVerified,
    s.deliveryBytes > 0 && s.deliveryBytes <= 500000,
    healthy(d, s.health, s.now),
  ]);
  return {
    subject: q.kind,
    results: r,
    canPay: r.every((i) => i.outcome !== "fail"),
    facts: {
      orderConfirmations: o.confirmations,
      requiredConfirmations: Math.max(24, p.confirmations),
      blocksBeforeDeadline: t.deadline - s.health.bitcoinHeight,
      requiredBlocksBeforeDeadline: policy(p).paymentMargin,
      secondsBeforeFallback: realTime(t.fallback) - s.now,
      spvInfoCellAgeSeconds: s.now - Math.floor(s.health.infoMs / 1000),
      spvBlocksBehindTip: s.health.bitcoinHeight - s.health.tip,
    },
  };
}
const omniWitness = mol.table({
  signature: mol.BytesOpt,
  identity: mol.BytesOpt,
  preimage: mol.BytesOpt,
});
/** Rebuild CCC's sign-only message over the full lock group and trailing CoBuild witnesses. */
export async function verifySeller(
  d: Deployment,
  seller: ccc.Script,
  payee: ccc.Hex,
  tx: ccc.Transaction,
  client: ccc.Client,
) {
  try {
    if (!omni(d, seller, payee)) return false;
    const copy = tx.clone(),
      i = await copy.findInputIndexByLock(seller, client);
    if (i === undefined || i < 0) return false;
    const w = copy.getWitnessArgs(i);
    if (!w?.lock || ccc.bytesFrom(w.lock).length !== 85) return false;
    const decoded = omniWitness.decode(w.lock);
    if (!decoded.signature || decoded.identity || decoded.preimage)
      return false;
    const sig = ccc.bytesFrom(decoded.signature);
    if (sig.length !== 65 || sig[0]! < 31 || sig[0]! > 34) return false;
    copy.setWitnessArgs(i, { ...w, lock: new Uint8Array(85) });
    const info = await copy.getSignHashInfo(seller, client);
    if (info?.position !== i) return false;
    const hash = ccc.messageHashBtcEcdsa(
      "CKB (Bitcoin Layer) transaction: " + info.message,
    );
    const pk = secp256k1.recoverPublicKey(
      ccc.bytesConcat([sig[0]! - 31], sig.slice(1)),
      hash,
      { prehash: false },
    );
    return (
      ccc.hexFrom(ccc.btcEcdsaPublicKeyHash(pk)).slice(2) ===
      seller.args.slice(4, -2)
    );
  } catch {
    return false;
  }
}
export function asset(
  tx: ccc.Transaction,
  d: Pick<Deployment, "spore" | "xudt">,
  input: ccc.Cell,
  to: ccc.CellOutput,
) {
  const type = input.cellOutput.type;
  if (!type) return;
  if (d.spore && codeMatches(type, d.spore)) {
    tx.addCellDeps(dep(d.spore));
    injectCobuild(tx, [assembleTransferSporeAction(input.cellOutput, to)]);
  } else if (d.xudt && codeMatches(type, d.xudt)) tx.addCellDeps(dep(d.xudt));
  else throw Error("unsupported asset");
}
export function move(
  cell: ccc.Cell,
  code: Code,
  d: Pick<Deployment, "spore" | "xudt">,
  to: ccc.Script,
  fee: bigint,
  limit: bigint,
  since: bigint,
  witness: ccc.Hex,
) {
  ensure(fee >= 0n && fee <= HARD_CAP && fee <= limit, "fee exceeds cap");
  const output = ccc.CellOutput.from({
    lock: to,
    type: cell.cellOutput.type,
    capacity: cell.cellOutput.capacity - fee,
  });
  ensure(
    output.capacity >=
      BigInt(output.occupiedSize + ccc.bytesFrom(cell.outputData).length) *
        100000000n,
    "output below occupied capacity",
  );
  const tx = ccc.Transaction.from({
    cellDeps: [dep(code)],
    inputs: [
      {
        previousOutput: cell.outPoint,
        cellOutput: cell.cellOutput,
        outputData: cell.outputData,
        since,
      },
    ],
    outputs: [output],
    outputsData: [cell.outputData],
  });
  tx.setWitnessArgs(0, { lock: witness });
  asset(tx, d, cell, output);
  return tx;
}
export type Seen = {
  outPoint: ccc.OutPointLike;
  instance: ccc.Hex;
  blockHash: ccc.Hex;
  createdMs: number;
};
export type Dependencies = { info?: Seen; client?: Seen & { height: number } };
export function conditions(t: Terms, median: number, deps: Dependencies) {
  const { info, client } = deps;
  const wait =
    client &&
    client.instance === t.spvTypeHash &&
    client.height >= t.deadline + t.depth
      ? Math.ceil(client.createdMs / 1000) + Number(t.wait)
      : null;
  const stall =
    info && info.instance === t.spvTypeHash
      ? Math.ceil(info.createdMs / 1000) + Number(t.stall)
      : null;
  const rule = (at: number | null) => ({
    opensAt: at,
    met: at !== null && Number.isSafeInteger(at) && median >= at,
  });
  return {
    wait: rule(wait),
    stall: rule(stall),
    fallback: rule(realTime(t.fallback)),
  };
}
export function reclaim(
  o: Order,
  path: "wait" | "stall" | "fallback",
  median: number,
  deps: Dependencies,
  fee: bigint,
) {
  const t = o.terms,
    rule = conditions(t, median, deps)[path];
  ensure(rule.met && rule.opensAt !== null, "reclaim not mature");
  const tx = move(
    o.cell,
    o.deployment.order,
    o.deployment,
    t.refund,
    fee,
    t.maxFee,
    ABS | BigInt(rule.opensAt),
    EXIT,
  );
  const dependency =
    path === "wait" ? deps.client : path === "stall" ? deps.info : undefined;
  if (dependency) {
    tx.headerDeps.push(dependency.blockHash);
    tx.addCellDeps({ outPoint: dependency.outPoint, depType: "code" });
  }
  return tx;
}
export function progress(
  t: Terms,
  s: {
    minedAt: number | null;
    tip: number;
    proofAvailable: boolean;
    firstMedian?: number;
    infoMs: number;
    median: number;
    delivered?: boolean;
  },
) {
  const proofHeight = s.minedAt === null ? null : s.minedAt + t.depth;
  const canDeliver =
    !s.delivered &&
    proofHeight !== null &&
    s.minedAt! <= t.deadline &&
    s.tip >= proofHeight &&
    s.proofAvailable;
  const fallback = realTime(t.fallback),
    stall = Math.ceil(s.infoMs / 1000) + Number(t.stall);
  const latestSafeMoment =
    s.firstMedian === undefined
      ? null
      : Math.min(fallback, s.firstMedian + Number(t.wait));
  const phase = s.delivered
    ? "delivered"
    : s.minedAt === null
      ? "unconfirmed"
      : s.minedAt > t.deadline
        ? "minedAfterDeadline"
        : !canDeliver
          ? "waitingForProof"
          : latestSafeMoment === null
            ? "deliverNow"
            : "deliverBeforeLatestSafeMoment";
  return {
    phase,
    proofHeight,
    canDeliver,
    latestSafeMoment,
    fallback,
    stall,
    atRisk: s.median >= Math.min(stall, latestSafeMoment ?? fallback),
  };
}
