import { ccc } from "@ckb-ccc/core";
import { parseBitcoin, type Funding } from "@ckb-ccc/bitcoin";
import { secp256k1 } from "@noble/curves/secp256k1.js";
import { probe } from "./chain.js";
import { fundAndSign, readWallet, submit } from "./client.js";
import {
  ensure,
  healthy,
  omni,
  policy,
  verifySeller,
  type Deployment,
  type Profile,
} from "./order.js";
import {
  listingPolicy,
  listingProgress,
  listingTestnet,
  lockListing,
} from "./listing.js";
import {
  saleCoin,
  saleScript,
  sellerTemplate,
  verifiedQuote,
  type Sale,
} from "./public-sale.js";
import { persist, type Journal } from "./wallet.js";
import type { Esplora } from "./bitcoin.js";

export type ListingSession = {
  profile: Profile;
  btc: Esplora;
  signer: ccc.SignerBtc;
  walletGenesis: () => Promise<string>;
};
export type ListingDraft = {
  source: ccc.Cell;
  anchor: Funding;
  price: bigint;
  depth: number;
  maxFee: bigint;
  storage: Journal;
  dedicated: boolean;
  supportsPartialSigning: boolean;
};
async function account(x: ListingSession, d: Deployment, depth: number) {
  const { profile: p, signer, btc, walletGenesis } = x;
  listingTestnet(p);
  const [wallet, owner, tip, health] = await Promise.all([
    readWallet(p, signer, btc, walletGenesis),
    signer.getRecommendedAddressObj(),
    signer.client.getTipHeader(),
    probe(signer.client, btc, d, depth),
  ]);
  ensure(healthy(d, health, Number(tip.timestamp / 1000n)), "stale SPV state");
  const key = ccc.bytesFrom(wallet.publicKey);
  ensure(
    key.length === 33 &&
      secp256k1.utils.isValidPublicKey(key) &&
      omni(d, owner.script, wallet.script) &&
      wallet.pkh.slice(2) === wallet.script.slice(6),
    "wallet identity mismatch",
  );
  return { owner: owner.script, wallet };
}
async function checkedAnchor(btc: Esplora, sale: Sale) {
  const { prev, out } = saleCoin(sale);
  ensure(
    out.amount > 546n && (await btc.status(prev.txid)) !== null,
    "confirmed, cancellable coin required",
  );
  await btc.verifyCoins([sale.anchor]);
}
export function settlementBudget(
  p: Profile,
  cell: Pick<ccc.Cell, "cellOutput" | "outputData">,
  anchor: Funding,
  coin?: Funding,
) {
  // Bound both stripped parents, the Spore, proof and fixed transaction overhead.
  const size = (f: Funding) =>
    ccc.bytesFrom(parseBitcoin(f.previousTx).stripped).length;
  const bytes =
    cell.cellOutput.toBytes().length +
    ccc.bytesFrom(cell.outputData).length +
    size(anchor) +
    (coin ? size(coin) : 0) +
    policy(p).proofReserveBytes +
    4096;
  ensure(bytes <= 500000, "oversized listing settlement");
  return bytes;
}

export async function createListing(
  x: ListingSession,
  draft: ListingDraft,
  feeRate?: bigint,
) {
  const { profile: p, btc, signer } = x,
    d = p.deployment;
  const { source, anchor, price, depth, maxFee, storage } = draft;
  ensure(
    draft.dedicated && draft.supportsPartialSigning,
    "dedicated coin and partial signing required",
  );
  ensure(d?.publicSales === true, "unsupported listing deployment");
  const sale = { seller: source.cellOutput.lock, price, anchor };
  const reservation = [
    "btc-ckb-pay",
    "reserved",
    p.bitcoinGenesis,
    saleCoin(sale).prev.txid,
    anchor.vout,
  ].join("/");
  const check = async () => {
    ensure(
      storage.getItem(reservation) === null,
      "listing coin already reserved",
    );
    const [{ owner }, current] = await Promise.all([
      account(x, d, depth),
      signer.client.getCellLiveNoCache(source.outPoint, true, true),
      checkedAnchor(btc, sale),
    ]);
    ensure(
      owner.eq(sale.seller) &&
        current &&
        current.cellOutput.eq(source.cellOutput) &&
        current.outputData === source.outputData,
      "source changed",
    );
  };
  const tx = lockListing(p, source, sale, depth, maxFee);
  settlementBudget(p, tx.getOutput(0)!, anchor);
  await check();
  const signed = await fundAndSign(tx, signer, feeRate);
  ensure(
    await verifySeller(
      d,
      sale.seller,
      saleScript(sale.seller),
      signed,
      signer.client,
    ),
    "invalid seller signature",
  );
  await check();
  const point = { txHash: signed.hash(), index: 0 };
  // Keep the reservation on an ambiguous RPC failure. Reconcile this exact tx before retrying.
  ensure(
    storage.getItem(reservation) === null,
    "listing coin already reserved",
  );
  persist(storage, reservation, { ckbGenesis: p.ckbGenesis, ...point });
  await submit(signer.client, signed);
  return point;
}

export async function availableListing(
  x: ListingSession,
  point: ccc.OutPointLike,
  asSeller: boolean,
) {
  const { profile: p, btc, signer } = x;
  listingTestnet(p);
  const state = await listingProgress(p, signer.client, btc, point);
  ensure(state.status === "available", "listing spent or waiting for a result");
  const { order: o, sale } = state,
    d = o.deployment;
  ensure(
    (asSeller || d === p.deployment) &&
      o.confirmations >= Math.max(24, p.confirmations),
    "inactive or immature listing",
  );
  listingPolicy(p, o.terms);
  const [{ wallet, owner }, valid] = await Promise.all([
    account(x, d, o.terms.depth),
    verifySeller(d, sale.seller, saleScript(sale.seller), o.tx, signer.client),
    checkedAnchor(btc, sale),
  ]);
  ensure(
    valid && (!asSeller || owner.eq(sale.seller)),
    "seller identity mismatch",
  );
  settlementBudget(p, o.cell, sale.anchor);
  return { o, sale, wallet, owner };
}
export async function signListing(x: ListingSession, point: ccc.OutPointLike) {
  const { o, sale, wallet } = await availableListing(x, point, true);
  const template = sellerTemplate(sale);
  const signed = await x.signer.signPsbt(template, {
    autoFinalized: false,
    inputsToSign: [
      { index: 0, publicKey: wallet.publicKey, sighashTypes: [0x83] },
    ],
  });
  const psbt = verifiedQuote(sale, signed);
  const next = await availableListing(x, point, true);
  ensure(
    next.o.blockHash === o.blockHash &&
      next.o.cell.outPoint.eq(o.cell.outPoint) &&
      sellerTemplate(next.sale) === template,
    "listing changed",
  );
  return {
    ckbGenesis: x.profile.ckbGenesis,
    bitcoinGenesis: x.profile.bitcoinGenesis,
    txHash: o.cell.outPoint.txHash,
    index: ccc.numToHex(o.cell.outPoint.index),
    blockHash: o.blockHash,
    psbt,
  };
}
export type SignedListing = Awaited<ReturnType<typeof signListing>>;
