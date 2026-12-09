/**
 * Values and small builders shared by the sample scenarios.
 *
 * The builders only fill in shapes. Outcomes (a check passed, a condition is
 * met, when a reclaim opens) are passed in by the scenario as written values.
 * The tests check that those written values agree with each other.
 */
import type {
  BuyerCheckId,
  ChainStatus,
  CkbLock,
  GoodsKind,
  OrderDraft,
  OrderTerms,
  OrderView,
  OutPoint,
  PaymentInstruction,
  PrePaymentReport,
  ReclaimConditions,
  SellerCheckId,
  SellerCheckReport,
  UnixSeconds,
} from '../pay';

// Example parameter values from the design doc, section 1.
export const DEPTH = 6; // c
export const WAIT_SECONDS = 60 * 60; // W: 60 minutes
export const STALL_SECONDS = 3 * 24 * 60 * 60; // SPV stall period: 3 days
export const MAX_FEE_SHANNONS = 1_000_000; // 0.01 CKB
export const REQUIRED_CONFIRMATIONS = 24;
export const REQUIRED_BLOCKS_BEFORE_DEADLINE = 15; // 检-7

export const BITCOIN_NETWORK = 'Bitcoin testnet';
export const CKB_NETWORK = 'CKB testnet';

/** UTC time written as an ISO string, as seconds. */
export function utc(iso: string): UnixSeconds {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    throw new Error(`bad sample time: ${iso}`);
  }
  return ms / 1000;
}

/**
 * Made-up hex of the given length, derived from a label so that the same label
 * always gives the same value. It is not a hash of anything.
 */
export function sampleHex(label: string, bytes = 32): string {
  let state = 2166136261;
  for (let i = 0; i < label.length; i += 1) {
    state = Math.imul(state ^ label.charCodeAt(i), 16777619) >>> 0;
  }
  let hex = '';
  for (let i = 0; i < bytes; i += 1) {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    hex += (state & 0xff).toString(16).padStart(2, '0');
  }
  return hex;
}

const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function sampleBech32(label: string, length: number): string {
  const hex = sampleHex(label, length);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += BECH32[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % 32];
  }
  return out;
}

/** Made-up native SegWit testnet address. Its checksum is not valid, so it cannot be paid by mistake. */
export function sampleBtcAddress(label: string): string {
  return `tb1q${sampleBech32(`btc:${label}`, 38)}`;
}

/** Made-up CKB testnet address. Its checksum is not valid either. */
export function sampleCkbAddress(label: string): string {
  return `ckt1q${sampleBech32(`ckb:${label}`, 90)}`;
}

export function sampleLock(label: string): CkbLock {
  return { address: sampleCkbAddress(label) };
}

export function sampleOutPoint(label: string, index = 0): OutPoint {
  return { txHash: `0x${sampleHex(`tx:${label}`)}`, index };
}

export const SPV_TYPE_HASH = `0x${sampleHex('spv-instance')}`;

export function chain(v: {
  btcTip: number;
  ckbTip: number;
  medianTime: UnixSeconds;
  spvHeight: number;
  infoCellAt: UnixSeconds;
}): ChainStatus {
  return {
    bitcoin: { network: BITCOIN_NETWORK, tipHeight: v.btcTip },
    ckb: { network: CKB_NETWORK, tipNumber: v.ckbTip, medianTime: v.medianTime },
    spv: { highestHeight: v.spvHeight, infoCellCreatedBlockTimestamp: v.infoCellAt },
  };
}

const SELLER_CHECK_IDS: SellerCheckId[] = [
  'seller-1',
  'seller-2',
  'seller-3',
  'seller-4',
  'seller-5',
  'seller-6',
  'seller-7',
];

export const BUYER_CHECK_IDS: BuyerCheckId[] = [
  'check-1',
  'check-2',
  'check-3',
  'check-4',
  'check-5',
  'check-6',
  'check-7',
  'check-8',
  'check-9',
  'check-10',
  'check-11',
  'check-12',
  'check-13',
  'check-14',
  'check-15',
];

/** A seller-side report in which the listed checks failed and the rest passed. */
export function sellerChecks(subject: GoodsKind, failed: SellerCheckId[] = []): SellerCheckReport {
  return {
    subject,
    results: SELLER_CHECK_IDS.map((id) => ({ id, outcome: failed.includes(id) ? 'fail' : 'pass' })),
    canLock: failed.length === 0,
  };
}

/**
 * A buyer-side report in which the listed checks failed and the rest passed.
 * For a payment request 检-6 does not apply (design section 2.7).
 */
export function buyerChecks(
  subject: GoodsKind,
  facts: Omit<PrePaymentReport['facts'], 'requiredConfirmations' | 'requiredBlocksBeforeDeadline'>,
  failed: BuyerCheckId[] = [],
): PrePaymentReport {
  return {
    subject,
    results: BUYER_CHECK_IDS.map((id) => {
      if (failed.includes(id)) {
        return { id, outcome: 'fail' };
      }
      if (subject === 'paymentRequest' && id === 'check-6') {
        return { id, outcome: 'notApplicable' };
      }
      return { id, outcome: 'pass' };
    }),
    canPay: failed.length === 0,
    facts: {
      ...facts,
      requiredConfirmations: REQUIRED_CONFIRMATIONS,
      requiredBlocksBeforeDeadline: REQUIRED_BLOCKS_BEFORE_DEADLINE,
    },
  };
}

/** Reclaim conditions as the scenario states them. `met` defaults to false for each. */
export function reclaimConditions(v: {
  requiredHeight: number;
  spvHeight: number;
  clientCell?: { seenHeight: number; createdAt: UnixSeconds; opensAt: UnixSeconds };
  waitMet?: boolean;
  infoCellAt: UnixSeconds;
  stallOpensAt: UnixSeconds;
  stallMet?: boolean;
  fallbackTime: UnixSeconds;
  fallbackMet?: boolean;
}): ReclaimConditions {
  return {
    wait: {
      requiredHeight: v.requiredHeight,
      spvHighestHeight: v.spvHeight,
      clientCell: v.clientCell
        ? {
            seenHeight: v.clientCell.seenHeight,
            createdBlockTimestamp: v.clientCell.createdAt,
            opensAt: v.clientCell.opensAt,
          }
        : null,
      met: v.waitMet ?? false,
    },
    stall: {
      infoCellCreatedBlockTimestamp: v.infoCellAt,
      stallSeconds: STALL_SECONDS,
      opensAt: v.stallOpensAt,
      met: v.stallMet ?? false,
    },
    fallback: { time: v.fallbackTime, met: v.fallbackMet ?? false },
  };
}

/** The payment instruction for an order, with a made-up commitment. */
export function instructionFor(order: OrderView): PaymentInstruction {
  return {
    ckbNetwork: CKB_NETWORK,
    orderOutPoint: order.outPoint,
    orderBlockHash: order.createdIn.blockHash,
    payeeScript: order.terms.payeeScript,
    amountSats: order.terms.amountSats,
    payVout: 0,
    commitment: `0x${sampleHex(`commit:${order.outPoint.txHash}:${order.outPoint.index}`)}`,
    payDeadlineHeight: order.terms.payDeadlineHeight,
    minDepth: order.terms.minDepth,
    reclaimWaitSeconds: order.terms.reclaimWaitSeconds,
    reclaimStallSeconds: order.terms.reclaimStallSeconds,
    reclaimFallbackTime: order.terms.reclaimFallbackTime,
  };
}

/** A live, unconsumed order cell made from a draft. */
export function lockedOrder(
  draft: OrderDraft,
  v: { outPoint: OutPoint; blockNumber: number; confirmations: number },
): OrderView {
  return {
    outPoint: v.outPoint,
    createdIn: { blockHash: `0x${sampleHex(`ckb-block:${v.blockNumber}`)}`, blockNumber: v.blockNumber },
    confirmations: v.confirmations,
    goods: draft.goods,
    terms: draft.terms,
    payeeBtcAddress: draft.payeeBtcAddress,
    state: 'live',
    consumedBy: null,
  };
}

/** Order terms with the example parameter values; the scenario supplies what differs per order. */
export function terms(
  v: Pick<
    OrderTerms,
    'payerPkh' | 'payeeScript' | 'amountSats' | 'payDeadlineHeight' | 'reclaimFallbackTime' | 'recipientLock' | 'refundLock'
  >,
): OrderTerms {
  return {
    mode: 0,
    spvTypeHash: SPV_TYPE_HASH,
    minDepth: DEPTH,
    reclaimWaitSeconds: WAIT_SECONDS,
    reclaimStallSeconds: STALL_SECONDS,
    maxFeeShannons: MAX_FEE_SHANNONS,
    ...v,
  };
}
