import { ccc } from "@ckb-ccc/core";
import { decodeClient, fetchProof, proofRpc } from "@ckb-ccc/bitcoin";
import {
  ensure,
  scriptOf,
  readOrder,
  conditions,
  progress,
  type Deployment,
  type Profile,
  type Order,
  type Dependencies,
  type Seen,
  type Health,
} from "./order.js";
import { inspectSpend } from "./payment.js";
import type { Esplora } from "./bitcoin.js";

export async function committed(ckb: ccc.Client, hash: ccc.Hex) {
  const r = await ckb.getTransactionNoCache(hash);
  ensure(
    r?.status === "committed" &&
      r.blockNumber !== undefined &&
      r.blockHash &&
      r.transaction.hash() === hash,
    "missing committed transaction",
  );
  const header = await ckb.getHeaderByNumberNoCache(r.blockNumber);
  ensure(header?.hash === r.blockHash, "noncanonical transaction");
  return { header, tx: r.transaction };
}
export async function loadCell(ckb: ccc.Client, point: ccc.OutPointLike) {
  const outPoint = ccc.OutPoint.from(point);
  const { tx, header } = await committed(ckb, outPoint.txHash);
  const output = tx.getOutput(outPoint.index);
  ensure(output, "missing output");
  const cell = ccc.Cell.from({
    outPoint,
    cellOutput: output.cellOutput,
    outputData: output.outputData,
  });
  const [current, tip] = await Promise.all([
    ckb.getCellLiveNoCache(outPoint, true, true),
    ckb.getTipHeader(),
  ]);
  ensure(
    !current ||
      (current.cellOutput.eq(cell.cellOutput) &&
        current.outputData === cell.outputData),
    "inconsistent live cell",
  );
  return {
    cell,
    tx,
    blockHash: header.hash,
    createdAt: Number(header.timestamp / 1000n),
    live: !!current,
    confirmations: Number(tip.number - header.number + 1n),
  };
}
export async function loadOrder(
  p: Profile,
  ckb: ccc.Client,
  point: ccc.OutPointLike,
) {
  const live = await loadCell(ckb, point);
  return { ...live, ...readOrder(p, live.cell, live.blockHash) };
}
export async function spendOf(ckb: ccc.Client, cell: ccc.Cell) {
  for await (const hit of ckb.findTransactionsByLock(
    cell.cellOutput.lock,
    null,
    false,
    "desc",
  )) {
    if (!hit.isInput) continue;
    const { tx } = await committed(ckb, hit.txHash);
    if (tx.inputs.some((i) => i.previousOutput.eq(cell.outPoint))) return tx;
  }
}
export async function receipt(ckb: ccc.Client, o: Order) {
  const tx = await spendOf(ckb, o.cell);
  return tx ? inspectSpend(o, tx) : undefined;
}
export async function ckbMedian(ckb: ccc.Client, before: bigint) {
  ensure(before >= 37n, "missing median window");
  const times: bigint[] = [];
  for (let i = 1n; i <= 37n; i += 6n) {
    const group = await Promise.all(
      Array.from({ length: Math.min(6, 38 - Number(i)) }, (_, j) =>
        ckb.getHeaderByNumberNoCache(before - i - BigInt(j)),
      ),
    );
    for (const h of group) {
      ensure(h, "missing median header");
      times.push(h.timestamp);
    }
  }
  return Number(times.sort((a, b) => Number(a - b))[18]! / 1000n);
}
type TimedClient = Seen & ReturnType<typeof decodeClient>;
export async function spvState(ckb: ccc.Client, d: Deployment) {
  const type = scriptOf(d),
    instance = type.hash();
  ensure(instance === d.spv.typeHash, "SPV type mismatch");
  let info: (Seen & { id: number }) | undefined;
  const clients: TimedClient[] = [];
  for await (const indexed of ckb.findCellsByType(type, true)) {
    const outPoint = indexed.outPoint;
    const cell = await ckb.getCellLiveNoCache(outPoint, true, true);
    if (!cell) continue;
    ensure(cell.cellOutput.type?.eq(type), "wrong SPV type");
    const { header } = await committed(ckb, outPoint.txHash);
    const seen = {
      instance,
      outPoint,
      createdMs: Number(header.timestamp),
      blockHash: header.hash,
    };
    const b = ccc.bytesFrom(cell.outputData);
    if (b.length === 1) {
      ensure(!info, "multiple SPV Info cells");
      info = { ...seen, id: b[0]! };
    } else clients.push({ ...seen, ...decodeClient(cell.outputData) });
  }
  const latest = clients.find((c) => c.id === info?.id);
  return { info, latest, clients };
}
export async function probe(
  ckb: ccc.Client,
  btc: Esplora,
  d: Deployment,
  depth: number,
): Promise<Health> {
  const { info, latest } = await spvState(ckb, d);
  ensure(info && latest, "missing SPV tip");
  const tip = latest.height,
    height = tip - depth;
  const [bitcoinHeight, bitcoinHash, txid] = await Promise.all([
    btc.height(),
    btc.hash(tip),
    btc.coinbase(height),
  ]);
  await fetchProof(ckb, proofRpc(d.spv.proofRpc, btc.send), d.spv.typeHash, {
    txid,
    height,
    index: 0,
    depth,
  });
  return {
    instance: info.instance,
    tip,
    bitcoinHeight,
    infoMs: info.createdMs,
    hash: latest.hash,
    bitcoinHash,
    probeInstance: d.spv.typeHash,
  };
}
// Walk back through instance updates until the height just before the crossing.
// The header's own time only applies to a concrete reclaim dependency.
export async function firstMedian(
  ckb: ccc.Client,
  d: Deployment,
  target: number,
) {
  const type = scriptOf(d);
  let crossing: bigint | undefined;
  const seen = new Set<string>();
  for await (const hit of ckb.findTransactionsByType(type, false, "desc", 50)) {
    if (hit.isInput || seen.has(hit.txHash)) continue;
    seen.add(hit.txHash);
    const { tx, header } = await committed(ckb, hit.txHash);
    const heights = tx.outputs.flatMap((out, i) => {
      const raw = tx.outputsData[i];
      return out.type?.eq(type) && raw && ccc.bytesFrom(raw).length === 113
        ? [decodeClient(raw).height]
        : [];
    });
    if (!heights.length) continue;
    if (Math.max(...heights) < target) break;
    crossing = header.number;
  }
  return crossing === undefined ? undefined : ckbMedian(ckb, crossing);
}
export async function reclaimState(ckb: ccc.Client, o: Order) {
  const median = await ckbMedian(ckb, (await ckb.getTipHeader()).number + 1n);
  let deps: Dependencies = {},
    unavailable = false;
  try {
    const { info, clients } = await spvState(ckb, o.deployment);
    const client = clients
      .filter((c) => c.height >= o.terms.deadline + o.terms.depth)
      .sort((a, b) => a.createdMs - b.createdMs)[0];
    deps = { info, client };
    unavailable = !info;
  } catch {
    unavailable = true;
  }
  return {
    median,
    deps,
    unavailable,
    paths: conditions(o.terms, median, deps),
  };
}
export async function deliveryState(
  ckb: ccc.Client,
  btc: Esplora,
  o: Order,
  txid: string,
) {
  const minedAt = await btc.status(txid);
  const { info, latest } = await spvState(ckb, o.deployment);
  ensure(info && latest, "missing SPV tip");
  const tip = latest.height,
    threshold = o.terms.deadline + o.terms.depth;
  const median = await ckbMedian(ckb, (await ckb.getTipHeader()).number + 1n);
  const first =
    tip >= threshold
      ? await firstMedian(ckb, o.deployment, threshold)
      : undefined;
  let proofAvailable = false;
  if (
    minedAt !== null &&
    minedAt <= o.terms.deadline &&
    tip >= minedAt + o.terms.depth
  ) {
    try {
      const index = await btc.position(txid, minedAt);
      await fetchProof(
        ckb,
        proofRpc(o.deployment.spv.proofRpc, btc.send),
        o.terms.spvTypeHash,
        { txid, height: minedAt, index, depth: o.terms.depth },
      );
      proofAvailable = true;
    } catch {
      /* Show the stall and fallback even when the proof service is down. */
    }
  }
  return {
    ...progress(o.terms, {
      minedAt,
      tip,
      proofAvailable,
      firstMedian: first,
      infoMs: info.createdMs,
      median,
    }),
    median,
    tip,
    minedAt,
    missingHistory: tip >= threshold && first === undefined,
  };
}
