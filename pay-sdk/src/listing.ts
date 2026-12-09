import { ccc, mol } from "@ckb-ccc/core";
import {
  parseBitcoin,
  fetchProof,
  proofRpc,
  type Parsed,
} from "@ckb-ccc/bitcoin";
import {
  asset,
  codeMatches,
  ensure,
  goodSpore,
  HARD_CAP,
  lock,
  move,
  omni,
  policy,
  proofCodec,
  scriptOf,
  type Profile,
  type Deployment,
} from "./order.js";
import { loadCell, spendOf } from "./chain.js";
import { networks } from "./client.js";
import { type Esplora } from "./bitcoin.js";
import {
  classifyListingSpend,
  saleCoin,
  saleScript,
  type Sale,
} from "./public-sale.js";

export const listingCodec = mol.table({
  spvTypeHash: mol.Byte32,
  listingTxid: mol.Byte32,
  listingVout: mol.Uint32,
  amount: mol.Uint64,
  price: mol.Uint64,
  depth: mol.Uint8,
  maxFee: mol.Uint64,
  refund: ccc.Script,
});
export const listingWitness = mol.table({
  listingTx: mol.Bytes,
  payment: proofCodec,
});
type Terms = ReturnType<typeof listingCodec.decode>;
const encode = (t: Terms) =>
  ccc.hexFrom(ccc.bytesConcat("0x50554231", listingCodec.encode(t)));
const display = (txid: ccc.Hex) =>
  ccc.hexFrom(ccc.bytesFrom(txid).reverse()).slice(2);
export function listingTestnet(p: Profile) {
  ensure(
    p.network === "Testnet3" || p.network === "Testnet4",
    "public sales require a testnet",
  );
}
function supported(d: Deployment | null): d is Deployment {
  return (
    !!d &&
    d.publicSales === true &&
    d.version === 0 &&
    scriptOf(d).hash() === d.spv.typeHash
  );
}
export function listingPolicy(p: Profile, t: Terms) {
  const cfg = policy(p);
  ensure(
    t.depth >= cfg.minimumDepth &&
      t.depth > 0 &&
      t.depth <= 255 &&
      Number.isInteger(t.depth) &&
      t.maxFee >= 0n &&
      t.maxFee <= HARD_CAP &&
      t.maxFee <= BigInt(cfg.maxFeeShannons),
    "unsafe depth or CKB fee limit",
  );
}
export function lockListing(
  p: Profile,
  source: ccc.Cell,
  s: Sale,
  depth: number,
  maxFee: bigint,
) {
  listingTestnet(p);
  const d = p.deployment;
  ensure(supported(d), "deployment does not support public sales");
  const { prev, out } = saleCoin(s);
  ensure(
    omni(d, s.seller, out.script) &&
      source.cellOutput.lock.eq(s.seller) &&
      goodSpore(source.cellOutput.type, source.outputData, d.spore),
    "wrong seller or Spore",
  );
  const terms = {
    spvTypeHash: d.spv.typeHash,
    listingTxid: ccc.hexFrom(ccc.bytesFrom("0x" + prev.txid).reverse()),
    listingVout: s.anchor.vout,
    amount: out.amount,
    price: s.price,
    depth,
    maxFee,
    refund: s.seller,
  };
  listingPolicy(p, terms);
  const output = ccc.CellOutput.from({
    type: source.cellOutput.type,
    lock: lock(d.order, encode(terms)),
    capacity: source.cellOutput.capacity,
  });
  const occupied =
    BigInt(output.occupiedSize + ccc.bytesFrom(source.outputData).length) *
    100000000n;
  if (output.capacity < occupied + maxFee) output.capacity = occupied + maxFee;
  const tx = ccc.Transaction.from({
    outputs: [output],
    outputsData: [source.outputData],
  });
  tx.addInput(source);
  asset(tx, d, source, output);
  return tx;
}
export async function loadListing(
  p: Profile,
  ckb: ccc.Client,
  point: ccc.OutPointLike,
) {
  const live = await loadCell(ckb, point),
    actual = live.cell.cellOutput.lock;
  ensure(actual.args.startsWith("0x50554231"), "not a public listing");
  const t = listingCodec.decode(ccc.bytesFrom(actual.args).slice(4));
  ensure(
    encode(t) === actual.args &&
      t.depth > 0 &&
      t.price > 0n &&
      t.amount > 0n &&
      t.price + t.amount <= 2100000000000000n,
    "invalid listing terms",
  );
  const matches = [p.deployment, ...p.previous]
    .filter(supported)
    .filter(
      (d) => codeMatches(actual, d.order) && d.spv.typeHash === t.spvTypeHash,
    );
  const d = matches[0];
  ensure(
    matches.length === 1 &&
      d &&
      omni(d, t.refund, saleScript(t.refund)) &&
      goodSpore(live.cell.cellOutput.type, live.cell.outputData, d.spore),
    "unknown or ambiguous public sale",
  );
  return {
    ...live,
    deployment: d,
    terms: t,
    ref: { outPoint: live.cell.outPoint, blockHash: live.blockHash },
    anchorId: display(t.listingTxid),
  };
}
export type Listing = Awaited<ReturnType<typeof loadListing>>;
export function listingSale(o: Listing, previousTx: ccc.Hex): Sale {
  const t = o.terms,
    s = {
      seller: t.refund,
      price: t.price,
      anchor: { previousTx, vout: t.listingVout },
    };
  const { prev, out } = saleCoin(s);
  ensure(
    prev.txid === o.anchorId && out.amount === t.amount,
    "listing coin mismatch",
  );
  return s;
}
export function listingReceipt(o: Listing, tx: ccc.Transaction) {
  const i = tx.inputs.findIndex((input) =>
    input.previousOutput.eq(o.cell.outPoint),
  );
  ensure(i >= 0, "unrelated receipt");
  const w = tx.getWitnessArgs(i)?.lock;
  ensure(w && w.startsWith("0x02000000"), "missing listing proof");
  const { listingTx, payment } = listingWitness.decode(
    ccc.bytesFrom(w).slice(4),
  );
  const sale = listingSale(o, listingTx),
    btc = parseBitcoin(payment.btcTx);
  const auth = payment.authorization;
  // The lock stores the buyer's signature separately from the txid preimage.
  if (auth && btc.inputs[1])
    btc.inputs[1].witness = [
      ccc.bytesFrom(auth.signature),
      ccc.bytesFrom(auth.pubkey),
    ];
  const result = classifyListingSpend(sale, o.ref, btc, payment.previous);
  const out = tx.outputs[i];
  ensure(
    out?.lock.eq(result.recipient) &&
      out.type?.eq(o.cell.cellOutput.type!) &&
      tx.outputsData[i] === o.cell.outputData &&
      out.capacity >=
        o.cell.cellOutput.capacity -
          (o.terms.maxFee < HARD_CAP ? o.terms.maxFee : HARD_CAP),
    "incorrect asset receipt",
  );
  return {
    status:
      result.kind === "cancel" ? ("returned" as const) : ("delivered" as const),
    txid: btc.txid,
    ckbTxHash: tx.hash(),
    recipient: result.recipient,
  };
}
async function outcome(btc: Esplora, o: Listing, sale: Sale, txid: string) {
  const tx = parseBitcoin(await btc.raw(txid));
  ensure(tx.txid === txid, "outspend changed");
  const previous = tx.inputs[1] ? await btc.raw(tx.inputs[1].txid) : undefined;
  const match = classifyListingSpend(sale, o.ref, tx, previous);
  return { tx, match };
}
export async function listingProgress(
  p: Profile,
  ckb: ccc.Client,
  btc: Esplora,
  point: ccc.OutPointLike,
) {
  await networks(p, ckb, btc);
  const o = await loadListing(p, ckb, point);
  if (!o.live) {
    const tx = await spendOf(ckb, o.cell);
    return tx
      ? { order: o, ...listingReceipt(o, tx) }
      : { order: o, status: "indexing" as const };
  }
  const sale = listingSale(o, await btc.raw(o.anchorId));
  const txid = await btc.outspend(o.anchorId, o.terms.listingVout);
  if (!txid) return { order: o, status: "available" as const, sale };
  const height = await btc.status(txid);
  if (height === null) return { order: o, status: "pending" as const, txid };
  const tip = await btc.height();
  if (tip < height + o.terms.depth)
    return { order: o, status: "confirming" as const, txid, height };
  const { tx, match } = await outcome(btc, o, sale, txid);
  return { order: o, status: "ready" as const, txid, height, tx, match, sale };
}

function witness(
  s: Sale,
  tx: Parsed,
  m: ReturnType<typeof classifyListingSpend>,
  proof: ccc.Hex,
) {
  const body = listingWitness.encode({
    listingTx: saleCoin(s).prev.stripped,
    payment: {
      btcTx: tx.stripped,
      proof,
      payVout: 0,
      authVin: m.kind === "purchase" ? 1 : 0,
      previous: m.previous,
      authorization: m.authorization,
    },
  });
  return ccc.hexFrom(ccc.bytesConcat("0x02000000", body));
}
export async function prepareListingSettlement(
  p: Profile,
  ckb: ccc.Client,
  btc: Esplora,
  point: ccc.OutPointLike,
  fee: bigint,
) {
  listingTestnet(p);
  const state = await listingProgress(p, ckb, btc, point);
  ensure(state.status === "ready", "confirmed listing spend required");
  const { order: o, txid, height, match } = state;
  const index = await btc.position(txid, height),
    depth = o.terms.depth;
  const verified = await fetchProof(
    ckb,
    proofRpc(o.deployment.spv.proofRpc, btc.send),
    o.terms.spvTypeHash,
    { txid, height, index, depth },
  );
  const w = witness(state.sale, state.tx, match, verified.proof);
  const tx = move(
    o.cell,
    o.deployment.order,
    o.deployment,
    match.recipient,
    fee,
    o.terms.maxFee,
    0n,
    w,
  );
  tx.headerDeps.push(o.blockHash);
  tx.addCellDeps(verified.dep);
  ensure(tx.toBytes().length + 4 <= 512000, "oversized settlement");
  await ckb.estimateCycles(tx);
  const current = await loadListing(p, ckb, point);
  ensure(
    current.live &&
      current.blockHash === o.blockHash &&
      (await btc.outspend(o.anchorId, o.terms.listingVout)) === txid &&
      (await btc.status(txid)) === height,
    "listing changed during proof lookup",
  );
  return tx;
}
