import { ccc } from "@ckb-ccc/core";
import {
  assertSignedPsbt,
  checkPayer,
  parseBitcoin,
  type Funding,
} from "@ckb-ccc/bitcoin";
import { Transaction } from "@scure/btc-signer";
import { ensure, type Profile } from "./order.js";
import {
  availableListing,
  settlementBudget,
  type ListingSession,
  type SignedListing,
} from "./offer.js";
import {
  cancellationTemplate,
  classifyListingSpend,
  purchaseTemplate,
} from "./public-sale.js";
import { persist, type Journal } from "./wallet.js";

export type ListingIntent = {
  point: ccc.OutPointLike;
  fee: bigint;
  storage: Journal;
} & (
  | { kind: "cancel" }
  | {
      kind: "purchase";
      quote: SignedListing;
      funding: Funding;
      expected: {
        sellerHash: ccc.Hex;
        price: bigint;
        sporeId: ccc.Hex;
        dataHash: ccc.Hex;
      };
    }
);
function journalKey(p: Profile, point: ccc.OutPointLike) {
  const o = ccc.OutPoint.from(point);
  return [
    "btc-ckb-pay",
    "listing",
    p.ckbGenesis,
    p.bitcoinGenesis,
    o.txHash,
    o.index,
  ].join("/");
}
export function savedListing(
  p: Profile,
  point: ccc.OutPointLike,
  store: Journal,
) {
  const record = store.getItem(journalKey(p, point));
  if (record === null) return;
  const entry = JSON.parse(record);
  ensure(
    entry &&
      typeof entry.raw === "string" &&
      parseBitcoin(entry.raw).txid === entry.txid,
    "invalid saved listing spend",
  );
  return entry as { txid: string; raw: ccc.Hex; kind: "cancel" | "purchase" };
}
const read = (psbt: ccc.Hex) =>
  Transaction.fromPSBT(ccc.bytesFrom(psbt), { allowUnknownOutputs: true });

export async function reviewListing(x: ListingSession, intent: ListingIntent) {
  const { profile: p, btc } = x,
    { point, fee, storage } = intent;
  ensure(
    !savedListing(p, point, storage),
    "reconcile saved listing spend before retrying",
  );
  const { o, sale, wallet, owner } = await availableListing(
    x,
    point,
    intent.kind === "cancel",
  );
  let psbt: ccc.Hex;
  if (intent.kind === "purchase") {
    const { quote: q, expected: e, funding } = intent;
    ensure(
      q.ckbGenesis === p.ckbGenesis &&
        q.bitcoinGenesis === p.bitcoinGenesis &&
        q.blockHash === o.blockHash &&
        q.txHash === o.cell.outPoint.txHash &&
        q.index === ccc.numToHex(o.cell.outPoint.index),
      "wrong quote reference",
    );
    ensure(
      e.price === sale.price &&
        e.sellerHash === sale.seller.hash() &&
        o.cell.cellOutput.type?.args === e.sporeId &&
        ccc.hashCkb(o.cell.outputData) === e.dataHash,
      "unexpected seller, price or Spore",
    );
    settlementBudget(p, o.cell, sale.anchor, funding);
    await btc.verifyCoins([funding]);
    psbt = purchaseTemplate(sale, o.ref, q.psbt, funding, owner, fee);
  } else psbt = cancellationTemplate(sale, fee);
  const index = intent.kind === "purchase" ? 1 : 0;
  const returned = read(psbt).getOutput(index).amount!;
  const debit = intent.kind === "purchase" ? sale.price + fee : fee;
  const reviewId = ccc.hashCkb(
    ccc.bytesConcat(
      p.ckbGenesis,
      "0x" + p.bitcoinGenesis,
      o.cell.outPoint.toBytes(),
      o.blockHash,
      psbt,
    ),
  );
  return {
    o,
    sale,
    psbt,
    reviewId,
    index,
    fee,
    debit,
    returned,
    recipient: owner,
    publicKey: wallet.publicKey,
  };
}

/** Pass the identifier of the preview the user confirmed, never one from a shared offer. */
export async function executeListing(
  x: ListingSession,
  intent: ListingIntent,
  confirmed: ccc.Hex,
) {
  const { point, storage, kind } = intent;
  const key = journalKey(x.profile, point);
  const review = await reviewListing(x, intent);
  ensure(confirmed === review.reviewId, "review the current listing spend");
  const { psbt, publicKey, index, o, sale } = review;
  const signed = await x.signer.signPsbt(psbt, {
    autoFinalized: true,
    inputsToSign: [{ index, publicKey, sighashTypes: [1] }],
  });
  const tx = assertSignedPsbt(psbt, signed);
  const result = classifyListingSpend(
    sale,
    o.ref,
    tx,
    intent.kind === "purchase" ? intent.funding.previousTx : undefined,
  );
  ensure(
    result.kind === kind && result.recipient.eq(review.recipient),
    "unexpected listing result",
  );
  if (kind === "purchase") {
    const pair = read(psbt).getInput(0).partialSig![0]!,
      [sig, pub] = tx.inputs[0]!.witness;
    ensure(
      tx.inputs[0]!.witness.length === 2 &&
        sig &&
        pub &&
        ccc.hexFrom(sig) === ccc.hexFrom(pair[1]) &&
        ccc.hexFrom(pub) === ccc.hexFrom(pair[0]),
      "changed seller witness",
    );
  } else
    checkPayer(
      tx,
      0,
      sale.anchor.previousTx,
      ccc.hexFrom(ccc.btcEcdsaPublicKeyHash(publicKey)),
      true,
    );
  const final = read(signed);
  if (!final.isFinal) final.finalize();
  const entry = { txid: tx.txid, raw: ccc.hexFrom(final.extract()), kind };
  const again = await reviewListing(x, intent);
  ensure(
    again.reviewId === confirmed &&
      journalKey(x.profile, intent.point) === key &&
      storage.getItem(key) === null,
    "listing changed during signing",
  );
  persist(storage, key, entry);
  const id = await x.signer.broadcastPsbt(ccc.hexFrom(final.toPSBT()));
  ensure(
    id.replace(/^0x/, "").toLowerCase() === entry.txid,
    "unexpected broadcast id",
  );
  return entry;
}
