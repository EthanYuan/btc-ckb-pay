/**
 * Shapes of the scripted sample data.
 *
 * A scenario is a list of steps. Each step holds a frame: everything the
 * interface in src/pay would report at that moment. Results such as "this check
 * passed" or "this reclaim condition is met" are written out in the frames.
 * Nothing in this folder evaluates a contract rule.
 */
import type {
  ChainStatus,
  OrderDraft,
  OrderView,
  OutPoint,
  PaymentInstruction,
  PaymentStatus,
  PrePaymentReport,
  ReceiptLookup,
  ReclaimConditions,
  SellerCheckReport,
} from '../pay';

export type ScenarioId = 'direct-payment' | 'payment-request' | 'seller-reclaims' | 'late-payment';

/** The actions a page can start through the interface. */
export type ActionKind = 'lockOrder' | 'pay' | 'deliver' | 'reclaim';

/** Who an address belongs to in a scenario. The page turns the role into a name. */
export type PartyRole = 'seller' | 'buyer' | 'payee' | 'payer';

export interface OrderRecord {
  order: OrderView;
  /** `null` once a payment exists or the cell is consumed: the page does not ask then. */
  prePayment: PrePaymentReport | null;
  instruction: PaymentInstruction;
  payment: PaymentStatus | null;
  /** `null` once the cell is consumed. */
  reclaim: ReclaimConditions | null;
  receipt: ReceiptLookup;
}

export interface Frame {
  chain: ChainStatus;
  /** Result of the seller's checks on the draft, while the order is not locked yet. */
  draftChecks: SellerCheckReport | null;
  orders: OrderRecord[];
}

/** The chain a step happens on. The sample player marks the step in that chain's colour. */
export type StepChain = 'ckb' | 'bitcoin';

/** Who or what moves the script to a step. */
export type StepActor = PartyRole | 'anyone' | 'miner' | 'spv' | 'clock';

export interface Step {
  id: string;
  chain: StepChain;
  actor: StepActor;
  /** The order the page is opened on at this step, when it differs from the scenario's. */
  openedOn?: OutPoint;
  frame: Frame;
  /** Actions the page can start at this step, and the step each one leads to. */
  on?: Partial<Record<ActionKind, string>>;
}

export interface Scenario {
  id: ScenarioId;
  /** The order the page is opened on, as a link or a saved order record would give it. */
  openedOn: OutPoint;
  /** What the seller's (or payee's) form holds before the order is locked. */
  draft: OrderDraft;
  /** Addresses that appear in the scenario and whose they are. */
  addressBook: Record<string, PartyRole>;
  steps: Step[];
}

export function outPointKey(outPoint: OutPoint): string {
  return `${outPoint.txHash}:${outPoint.index}`;
}
