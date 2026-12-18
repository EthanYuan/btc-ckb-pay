import { ccc } from "@ckb-ccc/core";
import {
  buildPsbt,
  cellCommitment,
  checkCommitment,
  type Funding,
  type Output,
  type Parsed,
  type Reference,
} from "@ckb-ccc/bitcoin";

export type Payment = { vout: number; recipient?: ccc.ScriptLike };

// The order determines which layout applies. Bind the complete recipient Script.
export function paymentDigest(ref: Reference, { vout, recipient }: Payment) {
  return cellCommitment(ref, {
    index: vout,
    hash:
      recipient === undefined ? undefined : ccc.Script.from(recipient).hash(),
  });
}

export function checkPaymentCommitment(
  tx: Parsed,
  ref: Reference,
  payment: Payment,
) {
  checkCommitment(tx, paymentDigest(ref, payment), {
    unique: true,
    otherOutput: payment.vout,
  });
}

export function paymentPsbt(
  ref: Reference,
  payment: Payment,
  inputs: Funding[],
  outputs: Output[],
  fee: bigint,
) {
  return buildPsbt(
    paymentDigest(ref, payment),
    { unique: true, otherOutput: payment.vout },
    inputs,
    outputs,
    fee,
  );
}
