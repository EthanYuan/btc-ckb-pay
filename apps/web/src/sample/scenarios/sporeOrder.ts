/**
 * The order used by three scenarios: Seller S sells Spore 17 to Buyer A for
 * 200,000 sats, the running example of the design doc. Heights follow case
 * D-72: D is 1000 and c is 6.
 */
import type { OrderDraft, OrderView, PaymentStatus } from '../../pay';
import {
  instructionFor,
  lockedOrder,
  sampleBtcAddress,
  sampleHex,
  sampleLock,
  sampleOutPoint,
  terms,
  utc,
} from '../fixtures';
import type { OrderRecord, PartyRole } from '../scenario';

/** CKB block that creates the order cell, at 2026-12-01 12:00:00 UTC. Bitcoin is at height 910 then. */
export const LOCK_BLOCK = 18_250_000;
/** D: the height at locking plus 90. */
export const DEADLINE = 1000;
/** D + c. */
export const DEADLINE_PLUS_DEPTH = 1006;
/** F: 30 days after the order is locked. */
export const FALLBACK = utc('2026-12-31T12:00:00Z');

const sellerLock = sampleLock('seller-s');
const buyerLock = sampleLock('buyer-a');
const sellerBtcAddress = sampleBtcAddress('seller-s');
const buyerPkh = `0x${sampleHex('pkh:buyer-a', 20)}`;

export const sporeDraft: OrderDraft = {
  goods: { kind: 'spore', sporeId: `0x${sampleHex('spore-17')}`, name: 'Spore 17', contentType: 'image/png' },
  terms: terms({
    payerPkh: buyerPkh,
    payeeScript: `0x0014${sampleHex('pkh:seller-s', 20)}`,
    amountSats: 200_000,
    payDeadlineHeight: DEADLINE,
    reclaimFallbackTime: FALLBACK,
    recipientLock: buyerLock,
    refundLock: sellerLock,
  }),
  payeeBtcAddress: sellerBtcAddress,
};

export const sporeOutPoint = sampleOutPoint('lock-spore-17');

export const sporeAddressBook: Record<string, PartyRole> = {
  [sellerLock.address]: 'seller',
  [sellerBtcAddress]: 'seller',
  [buyerLock.address]: 'buyer',
  [buyerPkh]: 'buyer',
};

export function sporeOrder(confirmations: number): OrderView {
  return lockedOrder(sporeDraft, { outPoint: sporeOutPoint, blockNumber: LOCK_BLOCK, confirmations });
}

/** The order after delivery or reclaim. */
export function consumedSporeOrder(
  confirmations: number,
  state: 'delivered' | 'reclaimed',
  txLabel: string,
): OrderView {
  return {
    ...sporeOrder(confirmations),
    state,
    consumedBy: { txHash: `0x${sampleHex(`tx:${txLabel}`)}`, witness: state === 'delivered' ? 'PayProof' : 'Reclaim' },
  };
}

/** Buyer A's payment, with the fields that change from step to step supplied by the scenario. */
export function sporePayment(
  v: Pick<PaymentStatus, 'minedAtHeight' | 'phase' | 'proofHeight' | 'spvHighestHeight' | 'proofAvailable' | 'canDeliver'> &
    Partial<Pick<PaymentStatus, 'deliveryConfirmed' | 'latestSafeMoment'>>,
): PaymentStatus {
  return {
    txid: sampleHex('btc-tx:pay-spore-17'),
    payVout: 0,
    amountSats: sporeDraft.terms.amountSats,
    deliveryConfirmed: false,
    latestSafeMoment: null,
    ...v,
  };
}

export function sporeRecord(
  order: OrderView,
  v: Pick<OrderRecord, 'prePayment' | 'payment' | 'reclaim'>,
): OrderRecord {
  const consumedBy = order.consumedBy;
  return {
    order,
    instruction: instructionFor(order),
    receipt:
      consumedBy === null
        ? { result: 'live' }
        : consumedBy.witness === 'Reclaim' || v.payment === null
          ? { result: 'reclaimed', ckbTxHash: consumedBy.txHash }
          : {
              result: 'receipt',
              ckbTxHash: consumedBy.txHash,
              btcTxid: v.payment.txid,
              payVout: v.payment.payVout,
              amountSats: v.payment.amountSats,
            },
    ...v,
  };
}
