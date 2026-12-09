/**
 * Draft of the SDK's public interface: the data it hands to an application.
 *
 * Everything here is plain data (strings, numbers, booleans, records, lists),
 * so the same shapes can be produced by an SDK written in any language. This
 * file imports nothing. Rule and case IDs (检-4, 卖-1, 取-1, 交-7, D-72) refer to
 * docs/design.zh-CN.md.
 *
 * Draft simplifications: amounts are JavaScript numbers, which is enough for
 * sample values; a real binding needs an integer type that holds 64 bits.
 */

/** Hex string. CKB hashes carry a `0x` prefix, Bitcoin txids do not. */
export type Hex = string;

/** Seconds since the UNIX epoch. */
export type UnixSeconds = number;

export interface OutPoint {
  txHash: Hex;
  index: number;
}

/** What the order cell holds. Buying CKB or xUDT uses the same lock and is not drafted yet. */
export type Goods =
  | { kind: 'spore'; sporeId: Hex; name: string; contentType: string }
  | { kind: 'paymentRequest'; memo: string };

export type GoodsKind = Goods['kind'];

export interface CkbLock {
  /** CKB address of the lock script. */
  address: string;
}

/** The order terms, decoded from the lock args (`PayOrder`, design section 2.1). */
export interface OrderTerms {
  /** 0: the recipient is fixed in the order. 1: chosen by the paying transaction (not drafted). */
  mode: 0 | 1;
  /** `spv_type_hash`: the SPV instance the order is bound to. */
  spvTypeHash: Hex;
  /** `payer_pkh`. `null` when the field is all zero, which means any payer. */
  payerPkh: Hex | null;
  /** `payee_script`: the Bitcoin script that must be paid. */
  payeeScript: Hex;
  /** `amount`, in satoshis. */
  amountSats: number;
  /** `pay_deadline_height`, D. */
  payDeadlineHeight: number;
  /** `min_depth`, c. */
  minDepth: number;
  /** `reclaim_wait`, W, in seconds. */
  reclaimWaitSeconds: number;
  /** `reclaim_stall`, in seconds. */
  reclaimStallSeconds: number;
  /** F: the seconds read from the low 56 bits of `reclaim_fallback`. */
  reclaimFallbackTime: UnixSeconds;
  /** `max_fee`, in shannons. */
  maxFeeShannons: number;
  /** `recipient_lock`. Required when mode is 0. */
  recipientLock: CkbLock | null;
  /** `refund_lock`: where a reclaim sends the cell. */
  refundLock: CkbLock;
}

/** An order that has not been locked yet: what the seller's (or payee's) page is about to sign. */
export interface OrderDraft {
  goods: Goods;
  terms: OrderTerms;
  /** The Bitcoin address whose script is `payee_script`. */
  payeeBtcAddress: string;
}

export type OrderState = 'live' | 'delivered' | 'reclaimed';

export interface OrderView {
  outPoint: OutPoint;
  /** The CKB block that created the order cell. Its hash is part of the payment commitment. */
  createdIn: { blockHash: Hex; blockNumber: number };
  /** CKB confirmations of that block. */
  confirmations: number;
  goods: Goods;
  terms: OrderTerms;
  payeeBtcAddress: string;
  state: OrderState;
  /** Set once the cell is consumed: the transaction, and which witness branch it used. */
  consumedBy: { txHash: Hex; witness: 'PayProof' | 'Reclaim' } | null;
}

export type CheckOutcome = 'pass' | 'fail' | 'notApplicable';

/** 卖-1 to 卖-7: what the seller's page checks before signing the lock transaction. */
export type SellerCheckId = 'seller-1' | 'seller-2' | 'seller-3' | 'seller-4' | 'seller-5' | 'seller-6' | 'seller-7';

/** 检-1 to 检-15: what the buyer's client checks before signing the payment. */
export type BuyerCheckId =
  | 'check-1'
  | 'check-2'
  | 'check-3'
  | 'check-4'
  | 'check-5'
  | 'check-6'
  | 'check-7'
  | 'check-8'
  | 'check-9'
  | 'check-10'
  | 'check-11'
  | 'check-12'
  | 'check-13'
  | 'check-14'
  | 'check-15';

export interface CheckResult<Id extends string> {
  id: Id;
  outcome: CheckOutcome;
}

export interface SellerCheckReport {
  /** Which wording of the checks applies: an order for goods, or a payment request. */
  subject: GoodsKind;
  results: CheckResult<SellerCheckId>[];
  /** True when every applicable check passed. */
  canLock: boolean;
}

export interface PrePaymentReport {
  subject: GoodsKind;
  results: CheckResult<BuyerCheckId>[];
  /** True when every applicable check passed. The buyer still has to confirm the reclaim conditions (检-10). */
  canPay: boolean;
  /** Values the checks looked at, for the page to show next to the result. */
  facts: {
    /** 检-1 */
    orderConfirmations: number;
    requiredConfirmations: number;
    /** 检-7: D minus the current Bitcoin height. Negative once D has passed. */
    blocksBeforeDeadline: number;
    requiredBlocksBeforeDeadline: number;
    /** 检-7: F minus the current CKB time. */
    secondsBeforeFallback: number;
    /** 检-15 */
    spvInfoCellAgeSeconds: number;
    spvBlocksBehindTip: number;
  };
}

/**
 * The payment instruction generated from the order cell (design section 2.6).
 * The client saves it before signing and lets the buyer export it.
 */
export interface PaymentInstruction {
  ckbNetwork: string;
  orderOutPoint: OutPoint;
  orderBlockHash: Hex;
  payeeScript: Hex;
  amountSats: number;
  /** Index of the output that pays the seller. */
  payVout: number;
  /** The 32-byte commitment carried in the OP_RETURN output. */
  commitment: Hex;
  payDeadlineHeight: number;
  minDepth: number;
  reclaimWaitSeconds: number;
  reclaimStallSeconds: number;
  reclaimFallbackTime: UnixSeconds;
}

export type PaymentPhase =
  /** Broadcast, not mined. */
  | 'unconfirmed'
  /** Mined in time; SPV has not seen the payment height plus c. */
  | 'waitingForProof'
  /** The proof can be fetched; no client cell has seen D + c yet. */
  | 'deliverNow'
  /** The proof can be fetched and a client cell has seen D + c: a latest safe moment is known. */
  | 'deliverBeforeLatestSafeMoment'
  /** Mined after D. This payment cannot deliver. */
  | 'minedAfterDeadline'
  /** The delivery transaction has confirmed. */
  | 'delivered';

export interface PaymentStatus {
  txid: Hex;
  payVout: number;
  amountSats: number;
  /** Block height of the payment, `null` while unconfirmed. */
  minedAtHeight: number | null;
  phase: PaymentPhase;
  /** Payment height plus c, `null` while unconfirmed. */
  proofHeight: number | null;
  /** How far the on-chain SPV has got. */
  spvHighestHeight: number;
  /** Whether this payment's proof can be fetched. */
  proofAvailable: boolean;
  /** Whether the delivery transaction has confirmed on CKB. */
  deliveryConfirmed: boolean;
  canDeliver: boolean;
  /**
   * The latest safe moment to deliver: the earlier of M₁ + W and F, to be
   * compared with CKB's median time. `null` until a client cell has seen D + c.
   */
  latestSafeMoment: { time: UnixSeconds; basis: 'wait' | 'fallback'; m1: UnixSeconds } | null;
}

export type ReclaimPath = 'wait' | 'stall' | 'fallback';

/** The three conditions of 取-1, each with what is currently known about it. */
export interface ReclaimConditions {
  wait: {
    /** D + c. */
    requiredHeight: number;
    spvHighestHeight: number;
    /** A live client cell that has seen `requiredHeight`, if there is one. */
    clientCell: {
      seenHeight: number;
      /** τ: timestamp of the CKB block that created this client cell. */
      createdBlockTimestamp: UnixSeconds;
      /** τ + W: a reclaim that references this cell is valid once CKB's median time reaches it. */
      opensAt: UnixSeconds;
    } | null;
    met: boolean;
  };
  stall: {
    /** τ₀: timestamp of the CKB block that created the live info cell. */
    infoCellCreatedBlockTimestamp: UnixSeconds;
    stallSeconds: number;
    /** τ₀ + stall period. Holds only while no SPV update replaces the info cell. */
    opensAt: UnixSeconds;
    met: boolean;
  };
  fallback: {
    /** F. */
    time: UnixSeconds;
    met: boolean;
  };
}

/** Result of looking up what consumed a payment request cell (design section 2.7). */
export type ReceiptLookup =
  /** The cell is still live: no receipt yet. */
  | { result: 'live' }
  /** Consumed with a PayProof witness: this CKB transaction is the receipt. */
  | { result: 'receipt'; ckbTxHash: Hex; btcTxid: Hex; payVout: number; amountSats: number }
  /** Consumed with a Reclaim witness: the request was taken back. Says nothing about whether BTC was paid. */
  | { result: 'reclaimed'; ckbTxHash: Hex }
  /** No such cell is known. */
  | { result: 'notFound' };

export interface ChainStatus {
  bitcoin: { network: string; tipHeight: number };
  ckb: {
    network: string;
    tipNumber: number;
    /** CKB's median time: what `since` time conditions are compared with. */
    medianTime: UnixSeconds;
  };
  /** The SPV instance on CKB that tracks Bitcoin. */
  spv: {
    highestHeight: number;
    infoCellCreatedBlockTimestamp: UnixSeconds;
  };
}
