/**
 * Draft of the SDK's public interface: what an application can ask for and do.
 *
 * The demo page uses nothing but this interface, so any other application can
 * do everything the page does. Today a scripted sample stands behind it; later
 * the real SDK does. The interface says nothing about the language the SDK is
 * written in: it is a list of calls with plain-data arguments and results.
 *
 * Section numbers and rule IDs refer to docs/design.zh-CN.md.
 */
import type {
  ChainStatus,
  Hex,
  OrderDraft,
  OrderView,
  OutPoint,
  PaymentInstruction,
  PaymentStatus,
  PrePaymentReport,
  ReceiptLookup,
  ReclaimConditions,
  ReclaimPath,
  SellerCheckReport,
} from './types';

export interface PayClient {
  /** Tip of both chains, CKB's median time, and how far the SPV instance has got. */
  getChainStatus(): Promise<ChainStatus>;

  // Seller (or payee of a payment request)

  /** Runs 卖-1 to 卖-7 on a draft, before anything is signed (section 2.6). */
  checkOrderDraft(draft: OrderDraft): Promise<SellerCheckReport>;

  /**
   * Has the seller sign the CKB transaction that puts the cell under the order
   * lock. A payment request is created the same way (section 2.7).
   */
  lockOrder(draft: OrderDraft): Promise<OutPoint>;

  // Anyone

  /** Reads an order cell and its terms. `null` when no such cell is known. */
  getOrder(outPoint: OutPoint): Promise<OrderView | null>;

  /** The three reclaim conditions of 取-1 and what is known about each. `null` once the cell is consumed. */
  getReclaimConditions(outPoint: OutPoint): Promise<ReclaimConditions | null>;

  // Buyer (or payer)

  /** Runs 检-1 to 检-15, with the wording for payment requests where it differs (sections 2.6, 2.7). */
  runPrePaymentChecks(outPoint: OutPoint): Promise<PrePaymentReport>;

  /** The payment instruction generated from the order cell, to save and export before signing (section 2.6). */
  getPaymentInstruction(outPoint: OutPoint): Promise<PaymentInstruction>;

  /**
   * Has the buyer sign the Bitcoin payment and broadcasts it. Refused unless
   * the buyer has confirmed the reclaim conditions shown to them (检-10).
   */
  pay(outPoint: OutPoint, options: { reclaimConditionsConfirmed: boolean }): Promise<{ txid: Hex }>;

  /**
   * After paying: how far SPV has got, whether the proof can be fetched,
   * whether delivery has confirmed (section 2.4). `null` when no payment for
   * this order is known.
   */
  getPaymentStatus(outPoint: OutPoint): Promise<PaymentStatus | null>;

  // Anyone, no signature

  /** Submits the payment and its SPV proof. The cell goes to the recipient lock in the order (交-7). */
  deliver(outPoint: OutPoint): Promise<{ txHash: Hex }>;

  /** Sends the cell back to the reclaim lock in the order, through one of the three conditions (取-1, 取-2). */
  reclaim(outPoint: OutPoint, path: ReclaimPath): Promise<{ txHash: Hex }>;

  /** Looks up what consumed a payment request cell, by its outpoint (section 2.7). */
  findReceipt(outPoint: OutPoint): Promise<ReceiptLookup>;

  /**
   * Calls `listener` whenever anything this client reports may have changed.
   * Returns a function that stops the notifications.
   */
  subscribe(listener: () => void): () => void;
}
