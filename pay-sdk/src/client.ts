import { ccc } from "@ckb-ccc/core";
import { fetchProof, proofRpc, type Funding } from "@ckb-ccc/bitcoin";
import {
  checkBeforePayment,
  checkDraft,
  ensure,
  reclaim,
  validateNetwork,
  verifySeller,
  type Wallet,
  type Draft,
  type Profile,
  type Quote,
} from "./order.js";
import {
  buildDelivery,
  lockOrder,
  matchPayment,
  planPayment,
} from "./payment.js";
import {
  history,
  payWithWallet,
  restoreRecipient,
  savedPayment,
  type Journal,
  type Review,
} from "./wallet.js";
import { loadOrder, probe, reclaimState, receipt } from "./chain.js";
import { accountScript, Esplora } from "./bitcoin.js";

export function networkClient(p: Profile): ccc.Client {
  const Client =
    p.network === "Mainnet" ? ccc.ClientPublicMainnet : ccc.ClientPublicTestnet;
  return new Client({ url: p.ckbRpc, fallbacks: [] });
}
export async function networks(p: Profile, ckb: ccc.Client, btc: Esplora) {
  const [genesis, bitcoinGenesis] = await Promise.all([
    ckb.getHeaderByNumberNoCache(0),
    btc.hash(0),
  ]);
  ensure(
    genesis?.hash === p.ckbGenesis && bitcoinGenesis === p.bitcoinGenesis,
    "network mismatch",
  );
  return { ckbGenesis: genesis.hash, bitcoinGenesis };
}
export async function readWallet(
  p: Profile,
  signer: ccc.SignerBtc,
  btc: Esplora,
  walletGenesis: () => Promise<string>,
): Promise<Wallet> {
  const [chains, account, key, network] = await Promise.all([
    networks(p, signer.client, btc),
    signer.getBtcAccount(),
    signer.getBtcPublicKey(),
    walletGenesis(),
  ]);
  const wallet = {
    ...chains,
    walletGenesis: network,
    script: accountScript(p, account),
    publicKey: ccc.hexFrom(key),
    pkh: ccc.hexFrom(ccc.btcEcdsaPublicKeyHash(key)),
  };
  ensure(validateNetwork(p, wallet), "wallet network mismatch");
  return wallet;
}
export async function submit(ckb: ccc.Client, tx: ccc.Transaction) {
  const checked = tx.clone();
  await ckb.estimateCycles(checked);
  const id = await ckb.sendTransaction(checked, "passthrough");
  ensure(id === checked.hash(), "unexpected CKB transaction id");
  return id;
}
// CCC may add fee inputs. Keep the one CoBuild message after all input witnesses.
export async function fundAndSign(
  tx: ccc.Transaction,
  signer: ccc.Signer,
  feeRate?: bigint,
) {
  const extra =
    tx.witnesses.length === tx.inputs.length + 1
      ? tx.witnesses.pop()
      : undefined;
  await tx.completeInputsByCapacity(signer);
  if (extra) tx.setWitness(tx.inputs.length, extra);
  await tx.completeFeeBy(signer, feeRate);
  if (extra) {
    const i = tx.witnesses.indexOf(extra);
    ensure(i >= 0, "missing transfer action");
    if (i !== tx.inputs.length) {
      tx.setWitness(i, "0x");
      tx.setWitness(tx.inputs.length, extra);
    }
  }
  const hash = tx.hash();
  const signed = await signer.signTransaction(tx);
  ensure(
    signed.hash() === hash &&
      (!extra || signed.witnesses[signed.inputs.length] === extra),
    "wallet changed order",
  );
  return signed;
}
type Session = {
  profile: Profile;
  signer: ccc.SignerBtc;
  walletGenesis: () => Promise<string>;
  btc?: Esplora;
};
type Purchase = Session & {
  point: ccc.OutPointLike;
  quote: Quote;
  funds: Funding[];
  fee: bigint;
  storage: Journal;
  confirmed: boolean;
};
type SellerSession =
  | Session
  | {
      profile: Profile;
      signer: ccc.Signer;
      btc?: Esplora;
      walletGenesis?: undefined;
    };

async function sellerInput(
  d: NonNullable<Profile["deployment"]>,
  quote: Quote,
  script: ccc.Hex,
  tx: ccc.Transaction,
  client: ccc.Client,
) {
  if (quote.payeeScript === undefined)
    return verifySeller(d, quote.seller, script, tx, client);
  // The CKB input authorizes this order. Independent BTC key ownership is not inferred.
  const i = await tx.findInputIndexByLock(quote.seller, client);
  return quote.payeeScript === script && i !== undefined && i >= 0;
}

export async function prepareOrder(
  s: SellerSession,
  draft: Draft,
  quote: Quote,
  source?: ccc.Cell,
  feeRate?: bigint,
) {
  const { profile: p, signer } = s,
    btc = s.btc ?? new Esplora(p);
  const d = p.deployment;
  ensure(d, "unconfigured");
  const sellerWallet = async () => {
    if (quote.payeeScript === undefined) {
      ensure(s.walletGenesis, "same-key verification requires a BTC wallet");
      return readWallet(p, s.signer, btc, s.walletGenesis);
    }
    const chains = await networks(p, signer.client, btc);
    if (s.walletGenesis)
      ensure(
        (await s.walletGenesis()) === p.bitcoinGenesis,
        "wallet network mismatch",
      );
    return chains;
  };
  const verify = async () => {
    const [wallet, health, tip, owner] = await Promise.all([
      sellerWallet(),
      probe(signer.client, btc, d, draft.terms.depth),
      signer.client.getTipHeader(),
      signer.getRecommendedAddressObj(),
    ]);
    ensure(owner.script.eq(quote.seller), "incorrect seller");
    const report = checkDraft(p, draft, quote, {
      wallet,
      health,
      now: Number(tip.timestamp / 1000n),
    });
    ensure(
      report.canLock,
      "invalid order: " +
        report.results
          .filter((x) => x.outcome === "fail")
          .map((x) => x.id)
          .join(","),
    );
  };
  await verify();
  const current = source
    ? await signer.client.getCellLiveNoCache(source.outPoint, true, true)
    : undefined;
  const signed = await fundAndSign(
    lockOrder(d, draft, quote, current),
    signer,
    feeRate,
  );
  await verify();
  ensure(
    await sellerInput(d, quote, draft.terms.payeeScript, signed, signer.client),
    "invalid seller authorization",
  );
  return signed;
}
export async function reviewPayment(s: Purchase): Promise<Review> {
  const { profile: p, signer, walletGenesis, point, quote, storage } = s,
    ckb = signer.client,
    btc = s.btc ?? new Esplora(p);
  const d = p.deployment;
  ensure(d, "unconfigured");
  const wallet = await readWallet(p, signer, btc, walletGenesis);
  const o = await loadOrder(p, ckb, point);
  const plan = planPayment(p, o, quote, s.funds, s.fee, wallet.script);
  const recipient = restoreRecipient(plan.instruction);
  const saved = savedPayment(storage, plan.instruction);
  const [health, identityVerified, inputsVerified, existing] =
    await Promise.all([
      probe(ckb, btc, d, o.terms.depth),
      sellerInput(d, quote, o.terms.payeeScript, o.tx, ckb),
      btc.verifyCoins(plan.selected),
      history(o, btc.payments(o, recipient)),
    ]);
  const fresh = await loadOrder(p, ckb, point);
  ensure(
    fresh.blockHash === o.blockHash &&
      fresh.cell.cellOutput.lock.eq(o.cell.cellOutput.lock),
    "order changed",
  );
  const now = Number((await ckb.getTipHeader()).timestamp / 1000n);
  const context = {
    wallet,
    health,
    now,
    identityVerified,
    inputsVerified,
    history: existing.status,
    pending: !!saved?.txid,
    confirmed: s.confirmed,
    deliveryBytes: plan.deliveryBytes,
  };
  return {
    order: fresh,
    plan,
    context,
    checks: checkBeforePayment(p, fresh, quote, context),
  };
}
export function pay(s: Purchase) {
  return payWithWallet({
    signer: s.signer,
    storage: s.storage,
    review: () => reviewPayment(s),
  });
}
export async function recover(
  p: Profile,
  ckb: ccc.Client,
  btc: Esplora,
  point: ccc.OutPointLike,
  storage: Journal,
  recipient?: ccc.Script,
) {
  await networks(p, ckb, btc);
  const o = await loadOrder(p, ckb, point);
  const saved = savedPayment(storage, {
    ckbNetwork: p.ckbGenesis,
    bitcoinGenesis: p.bitcoinGenesis,
    order: {
      tx_hash: o.cell.outPoint.txHash,
      index: ccc.numToHex(o.cell.outPoint.index),
    },
  });
  const chosen = saved ? restoreRecipient(saved.instruction) : recipient;
  const spend = o.live ? undefined : await receipt(ckb, o);
  const changedBlock =
    !!saved && saved.instruction.orderBlockHash !== o.blockHash;
  const existing =
    o.terms.mode === 1 && !chosen
      ? { status: "recipientRequired" as const, txid: undefined }
      : await history(o, btc.payments(o, chosen));
  const spending = new Set<string>();
  for (const input of saved?.inputs ?? []) {
    const txid = await btc.outspend(input.txid, input.vout);
    if (txid) spending.add(txid);
  }
  return {
    order: o,
    saved,
    changedBlock,
    spend,
    existing,
    spending: [...spending],
    needsReconciliation: !!saved?.txid && existing.txid !== saved.txid,
  };
}
export async function prepareDelivery(
  p: Profile,
  ckb: ccc.Client,
  btc: Esplora,
  point: ccc.OutPointLike,
  txid: string,
  fee: bigint,
  recipient?: ccc.Script,
) {
  await networks(p, ckb, btc);
  const o = await loadOrder(p, ckb, point);
  ensure(o.live, "order already spent");
  const c = await btc.candidate(o, txid, recipient);
  matchPayment(o, c);
  ensure(c.height !== null, "unconfirmed payment");
  const height = c.height,
    index = await btc.position(txid, height);
  const proof = await fetchProof(
    ckb,
    proofRpc(o.deployment.spv.proofRpc, btc.send),
    o.terms.spvTypeHash,
    { txid, height, index, depth: o.terms.depth },
  );
  const tx = buildDelivery(o, c, proof, fee);
  await ckb.estimateCycles(tx);
  return tx;
}
export async function prepareReclaim(
  p: Profile,
  ckb: ccc.Client,
  point: ccc.OutPointLike,
  path: "wait" | "stall" | "fallback",
  fee: bigint,
) {
  ensure(
    (await ckb.getHeaderByNumberNoCache(0))?.hash === p.ckbGenesis,
    "wrong CKB network",
  );
  const o = await loadOrder(p, ckb, point);
  ensure(o.live, "order already spent");
  const { median, deps } = await reclaimState(ckb, o);
  return reclaim(o, path, median, deps, fee);
}
