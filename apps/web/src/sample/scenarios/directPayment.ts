/**
 * Scenario: a direct payment from locking the order to delivery.
 *
 * Heights follow case D-72 of the design doc: D is 1000, the payment is mined
 * at 980, c is 6, and SPV sees 985, 986 and 1006 in turn.
 */
import { buyerChecks, chain, reclaimConditions, sellerChecks, utc } from '../fixtures';
import type { Scenario } from '../scenario';
import {
  consumedSporeOrder,
  DEADLINE_PLUS_DEPTH,
  FALLBACK,
  LOCK_BLOCK,
  sporeAddressBook,
  sporeDraft,
  sporeOrder,
  sporeOutPoint,
  sporePayment,
  sporeRecord,
} from './sporeOrder';

const PAYMENT_HEIGHT = 980;
const PROOF_HEIGHT = 986; // payment height + c

export const directPayment: Scenario = {
  id: 'direct-payment',
  openedOn: sporeOutPoint,
  draft: sporeDraft,
  addressBook: sporeAddressBook,
  steps: [
    {
      id: 'draft',
      chain: 'ckb',
      actor: 'seller',
      frame: {
        chain: chain({
          btcTip: 910,
          ckbTip: LOCK_BLOCK - 10,
          medianTime: utc('2026-12-01T11:58:20Z'),
          spvHeight: 910,
          infoCellAt: utc('2026-12-01T11:49:00Z'),
        }),
        draftChecks: sellerChecks('spore'),
        orders: [],
      },
      on: { lockOrder: 'confirming' },
    },
    {
      id: 'confirming',
      chain: 'ckb',
      actor: 'seller',
      frame: {
        chain: chain({
          btcTip: 910,
          ckbTip: LOCK_BLOCK + 9,
          medianTime: utc('2026-12-01T12:01:30Z'),
          spvHeight: 910,
          infoCellAt: utc('2026-12-01T11:49:00Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(9), {
            prePayment: buyerChecks(
              'spore',
              {
                orderConfirmations: 9,
                blocksBeforeDeadline: 90,
                secondsBeforeFallback: 2_591_910,
                spvInfoCellAgeSeconds: 750,
                spvBlocksBehindTip: 0,
              },
              ['check-1'],
            ),
            payment: null,
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 910,
              infoCellAt: utc('2026-12-01T11:49:00Z'),
              stallOpensAt: utc('2026-12-04T11:49:00Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
    },
    {
      id: 'checks-pass',
      chain: 'bitcoin',
      actor: 'buyer',
      frame: {
        chain: chain({
          btcTip: 978,
          ckbTip: LOCK_BLOCK + 1620,
          medianTime: utc('2026-12-01T16:30:00Z'),
          spvHeight: 978,
          infoCellAt: utc('2026-12-01T16:21:00Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(1620), {
            prePayment: buyerChecks('spore', {
              orderConfirmations: 1620,
              blocksBeforeDeadline: 22,
              secondsBeforeFallback: 2_575_800,
              spvInfoCellAgeSeconds: 540,
              spvBlocksBehindTip: 0,
            }),
            payment: null,
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 978,
              infoCellAt: utc('2026-12-01T16:21:00Z'),
              stallOpensAt: utc('2026-12-04T16:21:00Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
      on: { pay: 'waiting-for-proof' },
    },
    {
      id: 'waiting-for-proof',
      chain: 'bitcoin',
      actor: 'miner',
      frame: {
        chain: chain({
          btcTip: 985,
          ckbTip: LOCK_BLOCK + 1790,
          medianTime: utc('2026-12-01T16:58:20Z'),
          spvHeight: 985,
          infoCellAt: utc('2026-12-01T16:58:00Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(1790), {
            prePayment: null,
            payment: sporePayment({
              minedAtHeight: PAYMENT_HEIGHT,
              phase: 'waitingForProof',
              proofHeight: PROOF_HEIGHT,
              spvHighestHeight: 985,
              proofAvailable: false,
              canDeliver: false,
            }),
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 985,
              infoCellAt: utc('2026-12-01T16:58:00Z'),
              stallOpensAt: utc('2026-12-04T16:58:00Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
    },
    {
      id: 'deliver-now',
      chain: 'ckb',
      actor: 'spv',
      frame: {
        chain: chain({
          btcTip: 986,
          ckbTip: LOCK_BLOCK + 1815,
          medianTime: utc('2026-12-01T17:02:30Z'),
          spvHeight: 986,
          infoCellAt: utc('2026-12-01T17:02:10Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(1815), {
            prePayment: null,
            payment: sporePayment({
              minedAtHeight: PAYMENT_HEIGHT,
              phase: 'deliverNow',
              proofHeight: PROOF_HEIGHT,
              spvHighestHeight: 986,
              proofAvailable: true,
              canDeliver: true,
            }),
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 986,
              infoCellAt: utc('2026-12-01T17:02:10Z'),
              stallOpensAt: utc('2026-12-04T17:02:10Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
      on: { deliver: 'delivered' },
    },
    {
      // B₁, the first CKB block with a client cell that has seen D + c, has
      // timestamp 18:23:10. CKB's median time before it, M₁, is 18:20:05.
      id: 'latest-safe-moment',
      chain: 'ckb',
      actor: 'spv',
      frame: {
        chain: chain({
          btcTip: 1006,
          ckbTip: LOCK_BLOCK + 2304,
          medianTime: utc('2026-12-01T18:24:00Z'),
          spvHeight: 1006,
          infoCellAt: utc('2026-12-01T18:23:10Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(2304), {
            prePayment: null,
            payment: sporePayment({
              minedAtHeight: PAYMENT_HEIGHT,
              phase: 'deliverBeforeLatestSafeMoment',
              proofHeight: PROOF_HEIGHT,
              spvHighestHeight: 1006,
              proofAvailable: true,
              canDeliver: true,
              latestSafeMoment: {
                time: utc('2026-12-01T19:20:05Z'),
                basis: 'wait',
                m1: utc('2026-12-01T18:20:05Z'),
              },
            }),
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 1006,
              clientCell: {
                seenHeight: 1006,
                createdAt: utc('2026-12-01T18:23:10Z'),
                opensAt: utc('2026-12-01T19:23:10Z'),
              },
              infoCellAt: utc('2026-12-01T18:23:10Z'),
              stallOpensAt: utc('2026-12-04T18:23:10Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
      on: { deliver: 'delivered' },
    },
    {
      id: 'delivered',
      chain: 'ckb',
      actor: 'anyone',
      frame: {
        chain: chain({
          btcTip: 1008,
          ckbTip: LOCK_BLOCK + 2350,
          medianTime: utc('2026-12-01T18:31:40Z'),
          spvHeight: 1008,
          infoCellAt: utc('2026-12-01T18:31:00Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(consumedSporeOrder(2350, 'delivered', 'deliver-spore-17'), {
            prePayment: null,
            payment: sporePayment({
              minedAtHeight: PAYMENT_HEIGHT,
              phase: 'delivered',
              proofHeight: PROOF_HEIGHT,
              spvHighestHeight: 1008,
              proofAvailable: true,
              canDeliver: false,
              deliveryConfirmed: true,
            }),
            reclaim: null,
          }),
        ],
      },
    },
  ],
};
