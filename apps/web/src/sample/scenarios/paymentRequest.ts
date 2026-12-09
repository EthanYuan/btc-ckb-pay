/**
 * Scenario: a payment request and its receipt (design section 2.7).
 *
 * Payee P asks for 50,000 sats with no asset attached. Payer Q pays from a
 * wallet whose address was never registered. The last step opens a different
 * request of the same payee, one that was reclaimed.
 */
import type { OrderDraft, OrderView, PaymentStatus } from '../../pay';
import {
  buyerChecks,
  chain,
  instructionFor,
  lockedOrder,
  reclaimConditions,
  sampleBtcAddress,
  sampleHex,
  sampleLock,
  sampleOutPoint,
  sellerChecks,
  terms,
  utc,
} from '../fixtures';
import type { OrderRecord, Scenario } from '../scenario';

const LOCK_BLOCK = 18_250_000;
const DEADLINE = 1000;
const DEADLINE_PLUS_DEPTH = 1006;
const FALLBACK = utc('2026-12-31T12:00:00Z');
const PAYMENT_HEIGHT = 913;
const PROOF_HEIGHT = 919; // payment height + c

const payeeLock = sampleLock('payee-p');
const payeeBtcAddress = sampleBtcAddress('payee-p');
const payeeScript = `0x0014${sampleHex('pkh:payee-p', 20)}`;

const requestDraft: OrderDraft = {
  goods: { kind: 'paymentRequest', memo: 'INV-2026-1201' },
  terms: terms({
    payerPkh: null,
    payeeScript,
    amountSats: 50_000,
    payDeadlineHeight: DEADLINE,
    reclaimFallbackTime: FALLBACK,
    recipientLock: payeeLock,
    refundLock: payeeLock,
  }),
  payeeBtcAddress,
};

const requestOutPoint = sampleOutPoint('create-request-inv-1201');

const request = (confirmations: number): OrderView =>
  lockedOrder(requestDraft, { outPoint: requestOutPoint, blockNumber: LOCK_BLOCK, confirmations });

const payment = (
  v: Pick<PaymentStatus, 'phase' | 'spvHighestHeight' | 'canDeliver' | 'deliveryConfirmed'>,
): PaymentStatus => ({
  txid: sampleHex('btc-tx:pay-inv-1201'),
  payVout: 0,
  amountSats: 50_000,
  minedAtHeight: PAYMENT_HEIGHT,
  proofHeight: PROOF_HEIGHT,
  proofAvailable: true,
  latestSafeMoment: null,
  ...v,
});

const paidRequest: OrderView = {
  ...request(222),
  state: 'delivered',
  consumedBy: { txHash: `0x${sampleHex('tx:receipt-inv-1201')}`, witness: 'PayProof' },
};

const paidRecord: OrderRecord = {
  order: paidRequest,
  prePayment: null,
  instruction: instructionFor(paidRequest),
  payment: payment({ phase: 'delivered', spvHighestHeight: 920, canDeliver: false, deliveryConfirmed: true }),
  reclaim: null,
  receipt: {
    result: 'receipt',
    ckbTxHash: `0x${sampleHex('tx:receipt-inv-1201')}`,
    btcTxid: sampleHex('btc-tx:pay-inv-1201'),
    payVout: 0,
    amountSats: 50_000,
  },
};

// An earlier request of the same payee. It was consumed through the Reclaim branch.
const earlierOutPoint = sampleOutPoint('create-request-inv-1117');

const earlierRequest: OrderView = {
  ...lockedOrder(
    {
      goods: { kind: 'paymentRequest', memo: 'INV-2026-1117' },
      terms: terms({
        payerPkh: null,
        payeeScript,
        amountSats: 80_000,
        payDeadlineHeight: 640,
        reclaimFallbackTime: utc('2026-12-17T09:00:00Z'),
        recipientLock: payeeLock,
        refundLock: payeeLock,
      }),
      payeeBtcAddress,
    },
    { outPoint: earlierOutPoint, blockNumber: 18_129_040, confirmations: 121_182 },
  ),
  state: 'reclaimed',
  consumedBy: { txHash: `0x${sampleHex('tx:reclaim-inv-1117')}`, witness: 'Reclaim' },
};

const earlierRecord: OrderRecord = {
  order: earlierRequest,
  prePayment: null,
  instruction: instructionFor(earlierRequest),
  payment: null,
  reclaim: null,
  receipt: { result: 'reclaimed', ckbTxHash: `0x${sampleHex('tx:reclaim-inv-1117')}` },
};

const afterReceipt = chain({
  btcTip: 920,
  ckbTip: LOCK_BLOCK + 222,
  medianTime: utc('2026-12-01T12:37:00Z'),
  spvHeight: 920,
  infoCellAt: utc('2026-12-01T12:36:30Z'),
});

export const paymentRequest: Scenario = {
  id: 'payment-request',
  openedOn: requestOutPoint,
  draft: requestDraft,
  addressBook: {
    [payeeLock.address]: 'payee',
    [payeeBtcAddress]: 'payee',
  },
  steps: [
    {
      id: 'draft',
      chain: 'ckb',
      actor: 'payee',
      frame: {
        chain: chain({
          btcTip: 910,
          ckbTip: LOCK_BLOCK - 10,
          medianTime: utc('2026-12-01T11:58:20Z'),
          spvHeight: 910,
          infoCellAt: utc('2026-12-01T11:49:00Z'),
        }),
        draftChecks: sellerChecks('paymentRequest'),
        orders: [],
      },
      on: { lockOrder: 'checks-pass' },
    },
    {
      id: 'checks-pass',
      chain: 'bitcoin',
      actor: 'payer',
      frame: {
        chain: chain({
          btcTip: 912,
          ckbTip: LOCK_BLOCK + 30,
          medianTime: utc('2026-12-01T12:05:00Z'),
          spvHeight: 912,
          infoCellAt: utc('2026-12-01T12:01:00Z'),
        }),
        draftChecks: null,
        orders: [
          {
            order: request(30),
            prePayment: buyerChecks('paymentRequest', {
              orderConfirmations: 30,
              blocksBeforeDeadline: 88,
              secondsBeforeFallback: 2_591_700,
              spvInfoCellAgeSeconds: 240,
              spvBlocksBehindTip: 0,
            }),
            instruction: instructionFor(request(30)),
            payment: null,
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 912,
              infoCellAt: utc('2026-12-01T12:01:00Z'),
              stallOpensAt: utc('2026-12-04T12:01:00Z'),
              fallbackTime: FALLBACK,
            }),
            receipt: { result: 'live' },
          },
        ],
      },
      on: { pay: 'deliver-now' },
    },
    {
      id: 'deliver-now',
      chain: 'ckb',
      actor: 'spv',
      frame: {
        chain: chain({
          btcTip: 919,
          ckbTip: LOCK_BLOCK + 198,
          medianTime: utc('2026-12-01T12:33:00Z'),
          spvHeight: 919,
          infoCellAt: utc('2026-12-01T12:32:40Z'),
        }),
        draftChecks: null,
        orders: [
          {
            order: request(198),
            prePayment: null,
            instruction: instructionFor(request(198)),
            payment: payment({
              phase: 'deliverNow',
              spvHighestHeight: 919,
              canDeliver: true,
              deliveryConfirmed: false,
            }),
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 919,
              infoCellAt: utc('2026-12-01T12:32:40Z'),
              stallOpensAt: utc('2026-12-04T12:32:40Z'),
              fallbackTime: FALLBACK,
            }),
            receipt: { result: 'live' },
          },
        ],
      },
      on: { deliver: 'receipt' },
    },
    {
      id: 'receipt',
      chain: 'ckb',
      actor: 'anyone',
      frame: { chain: afterReceipt, draftChecks: null, orders: [paidRecord, earlierRecord] },
    },
    {
      id: 'reclaimed-request',
      chain: 'ckb',
      actor: 'payee',
      openedOn: earlierOutPoint,
      frame: { chain: afterReceipt, draftChecks: null, orders: [paidRecord, earlierRecord] },
    },
  ],
};
