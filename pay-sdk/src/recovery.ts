import { ccc } from "@ckb-ccc/core";
import { parseBitcoin } from "@ckb-ccc/bitcoin";
import {
  agreementHash,
  checkBundle,
  checkSecret,
  fundingScript,
  saveBundle,
  swapLock,
  type Bundle,
  type SwapConfig,
} from "./agreement.js";
import type { Journal } from "./wallet.js";
import { ensure, EXIT } from "./order.js";
import {
  checkSpore,
  observeSecret,
  type Clocks,
  type FundingCell,
} from "./swap.js";
import { loadCell, spendOf, ckbMedian } from "./chain.js";
import type { Esplora } from "./bitcoin.js";

export async function clocks(ckb: ccc.Client, btc: Esplora): Promise<Clocks> {
  const tip = await ckb.getTipHeader();
  const [bitcoinMedian, median] = await Promise.all([
    btc.median(),
    ckbMedian(ckb, tip.number + 1n),
  ]);
  return {
    local: Math.floor(Date.now() / 1000),
    tip: Number(tip.timestamp / 1000n),
    bitcoinMedian,
    ckbMedian: median,
  };
}
export async function observeClaim(
  ckb: ccc.Client,
  b: Bundle,
  point: ccc.OutPointLike,
  txHash: ccc.Hex,
  now: number,
  vault: Journal,
) {
  const seen = await ckb.getTransactionNoCache(txHash);
  ensure(
    seen && seen.transaction.hash() === txHash,
    "missing claim transaction",
  );
  // A valid preimage is useful even if the claim is later evicted or replaced.
  observeSecret(b, point, seen.transaction, now, vault);
}
async function scanDeposits(
  p: SwapConfig,
  b: Bundle,
  ckb: ccc.Client,
  vault: Journal,
  now: number,
) {
  const o = b.deal,
    found = [];
  const seen = new Set<string>();
  for await (const row of ckb.findTransactionsByLock(
    swapLock(p, o),
    null,
    false,
    "desc",
  )) {
    if (row.isInput) continue;
    const point = { txHash: row.txHash, index: ccc.numToHex(row.cellIndex) };
    if (seen.has(JSON.stringify(point))) continue;
    seen.add(JSON.stringify(point));
    const locked = await loadCell(ckb, point);
    try {
      checkSpore(p, o, locked.cell, true);
    } catch {
      continue;
    }
    const spend = locked.live ? undefined : await spendOf(ckb, locked.cell);
    let status = locked.live ? "locked" : "unknown";
    if (spend) {
      const i = spend.inputs.findIndex((x) => x.previousOutput.eq(point));
      if (spend.getWitnessArgs(i)?.lock === EXIT) status = "refunded";
      else {
        observeSecret(b, point, spend, now, vault);
        status = "claimed";
      }
    }
    found.push({ point, locked, status, spentBy: spend?.hash() });
  }
  return found;
}
async function scanFunding(
  b: Bundle,
  btc: Esplora,
  now: number,
  vault: Journal,
) {
  const o = b.deal,
    found = [];
  const { script, witnessScript } = fundingScript(o);
  const seen = new Set<string>();
  for await (const row of btc.transactions(script)) {
    if (seen.has(row.txid)) continue;
    seen.add(row.txid);
    const raw = await btc.raw(row.txid),
      tx = parseBitcoin(raw);
    for (const [vout, out] of tx.outputs.entries()) {
      if (out.script !== script || out.amount !== BigInt(o.amount)) continue;
      const point = { txid: tx.txid, vout },
        height = await btc.status(tx.txid);
      const spentBy = await btc.outspend(tx.txid, vout);
      const funding: FundingCell = {
        raw,
        vout,
        confirmations: height === null ? 0 : (await btc.height()) - height + 1,
        live: !spentBy,
      };
      let status = spentBy ? "unknown" : "locked";
      if (spentBy) {
        const spender = parseBitcoin(await btc.raw(spentBy));
        const input = spender.inputs.find(
          (i) => i.txid === tx.txid && i.vout === vout,
        );
        const w = input?.witness;
        ensure(
          w && w.length >= 3 && ccc.hexFrom(w.at(-1)!) === witnessScript,
          "unrelated Bitcoin spend",
        );
        const pending = (await btc.status(spentBy)) === null;
        if (w.length === 4 && w[2]!.length === 1 && w[2]![0] === 1) {
          const secret = ccc.hexFrom(w[1]!);
          checkSecret(o, secret);
          saveBundle(
            b,
            { secret, observedAt: now, disclosure: "possiblyPublic" },
            vault,
          );
          status = pending ? "pendingClaim" : "claimed";
        } else if (w.length === 3 && w[1]!.length === 0)
          status = pending ? "pendingRefund" : "refunded";
      }
      found.push({ point, funding, status, spentBy });
    }
  }
  return found;
}
export async function reopenSwap(
  p: SwapConfig,
  b: Bundle,
  ckb: ccc.Client,
  btc: Esplora,
  vault: Journal,
  now = Math.floor(Date.now() / 1000),
) {
  const digest = agreementHash(b.deal);
  checkBundle(p, b, digest);
  ensure(b.verified === digest, "unverified swap");
  ensure(
    (await ckb.getHeaderByNumberNoCache(0))?.hash === p.ckbGenesis &&
      (await btc.hash(0)) === p.bitcoinGenesis,
    "wrong swap network",
  );
  const before = JSON.stringify(b);
  // Rediscover both outpoints. A copied backup can predate broadcast or an RBF replacement.
  const deposits = await scanDeposits(p, b, ckb, vault, now);
  const funding = await scanFunding(b, btc, now, vault);
  const changes = {
    funding: funding.length === 1 ? funding[0]!.point : undefined,
    deposit: deposits.length === 1 ? deposits[0]!.point : undefined,
  };
  saveBundle(b, changes, vault);
  return {
    deposits,
    funding,
    disclosure: b.disclosure,
    backupChanged: before !== JSON.stringify(b),
    ambiguous: funding.length > 1 || deposits.length > 1,
  };
}
export async function broadcastBitcoin(
  btc: Esplora,
  signed: { raw: ccc.Hex; txid: string },
) {
  ensure(
    (await btc.hash(0)) === btc.profile.bitcoinGenesis &&
      parseBitcoin(signed.raw).txid === signed.txid,
    "wrong Bitcoin network or transaction",
  );
  const res = await btc.send(btc.profile.bitcoinApi + "/tx", {
    method: "POST",
    body: signed.raw.slice(2),
    headers: { "Content-Type": "text/plain" },
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  ensure(
    res.ok && (await res.text()).trim() === signed.txid,
    "Bitcoin broadcast failed or returned another txid",
  );
  return signed.txid;
}
