import { ccc } from "@ckb-ccc/core";
import { assertSignedPsbt, parseBitcoin } from "@ckb-ccc/bitcoin";
import { Transaction } from "@scure/btc-signer";
import {
  checkBeforePayment,
  ensure,
  type Context,
  type Live,
  type Order,
} from "./order.js";
import { matchPayment, type Candidate, type Plan } from "./payment.js";

export interface Journal {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export type Review = {
  order: Live;
  plan: Plan;
  context: Context;
  checks: ReturnType<typeof checkBeforePayment>;
};
type Instruction = Plan["instruction"];
type Entry = {
  instruction: Instruction;
  txid?: string;
  inputs?: { txid: string; vout: number }[];
};
export function paymentKey(
  i: Pick<Instruction, "ckbNetwork" | "bitcoinGenesis" | "order">,
) {
  return [
    "btc-ckb-pay",
    i.ckbNetwork,
    i.bitcoinGenesis,
    i.order.tx_hash,
    i.order.index,
  ].join("/");
}
export function persist(store: Journal, key: string, value: unknown) {
  const raw = JSON.stringify(value);
  store.setItem(key, raw);
  ensure(store.getItem(key) === raw, "storage readback failed");
}
export function savedPayment(
  store: Journal,
  i: Pick<Instruction, "ckbNetwork" | "bitcoinGenesis" | "order">,
): Entry | undefined {
  const data = store.getItem(paymentKey(i));
  if (data === null) return;
  const e = JSON.parse(data);
  ensure(
    e?.instruction &&
      paymentKey(e.instruction) === paymentKey(i) &&
      (e.txid === undefined || /^[0-9a-f]{64}$/.test(e.txid)),
    "invalid saved payment",
  );
  return e;
}
export function restoreRecipient(i: Instruction) {
  const s = i.recipientLock;
  return s
    ? ccc.Script.from({
        codeHash: s.code_hash,
        hashType: s.hash_type,
        args: s.args,
      })
    : undefined;
}
type WalletAction = {
  storage: Journal;
  review: () => Promise<Review>;
  signer: Pick<ccc.SignerBtc, "signPsbt" | "broadcastPsbt">;
};
export async function payWithWallet({ storage, review, signer }: WalletAction) {
  const first = await review();
  ensure(first.checks.canPay, "payment checks failed");
  const { instruction, psbt } = first.plan,
    key = paymentKey(instruction);
  const snapshot = JSON.stringify(instruction);
  ensure(!savedPayment(storage, instruction)?.txid, "pending payment");
  persist(storage, key, { instruction });
  const signed = await signer.signPsbt(psbt, { autoFinalized: true });
  const tx = assertSignedPsbt(psbt, signed);
  const finalized = Transaction.fromPSBT(ccc.bytesFrom(signed), {
    allowUnknownOutputs: true,
  });
  if (!finalized.isFinal) finalized.finalize();
  const raw = ccc.hexFrom(finalized.extract());
  const next = await review();
  ensure(
    next.checks.canPay &&
      next.plan.psbt === psbt &&
      JSON.stringify(next.plan.instruction) === snapshot,
    "payment changed during signing",
  );
  matchPayment(next.order, {
    raw,
    height: null,
    previous: next.plan.selected.map((x) => x.previousTx),
    recipient: restoreRecipient(next.plan.instruction),
  });
  const current = savedPayment(storage, instruction);
  ensure(
    current &&
      !current.txid &&
      JSON.stringify(current.instruction) === snapshot,
    "pending or changed payment",
  );
  const entry = {
    instruction: next.plan.instruction,
    txid: tx.txid,
    inputs: tx.inputs.map(({ txid, vout }) => ({ txid, vout })),
  };
  // The network can accept a transaction even when the wallet never returns.
  persist(storage, key, entry);
  const sent = await signer.broadcastPsbt(ccc.hexFrom(finalized.toPSBT()));
  ensure(
    sent.replace(/^0x/, "").toLowerCase() === tx.txid,
    "broadcast txid mismatch",
  );
  return entry;
}
export async function history(o: Order, stream: AsyncIterable<Candidate>) {
  let pending: Candidate | undefined;
  for await (const c of stream) {
    try {
      matchPayment(o, c);
    } catch {
      continue;
    }
    if (c.height !== null)
      return {
        status: "confirmed" as const,
        txid: parseBitcoin(c.raw).txid,
        candidate: c,
      };
    pending = c;
  }
  return pending
    ? {
        status: "unconfirmed" as const,
        txid: parseBitcoin(pending.raw).txid,
        candidate: pending,
      }
    : { status: "clear" as const };
}
