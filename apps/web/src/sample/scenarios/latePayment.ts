/**
 * Scenario: the buyer pays in time by the client's checks, but the payment is
 * mined after the latest payment height D. It cannot deliver; the seller
 * reclaims the asset later and has the BTC as well.
 */
import { buyerChecks, chain, DEPTH, reclaimConditions, utc } from '../fixtures';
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

const LATE_HEIGHT = 1002;

const minedLate = (spvHighestHeight: number) =>
  sporePayment({
    minedAtHeight: LATE_HEIGHT,
    phase: 'minedAfterDeadline',
    proofHeight: LATE_HEIGHT + DEPTH,
    spvHighestHeight,
    proofAvailable: false,
    canDeliver: false,
  });

export const latePayment: Scenario = {
  id: 'late-payment',
  openedOn: sporeOutPoint,
  draft: sporeDraft,
  addressBook: sporeAddressBook,
  steps: [
    {
      id: 'checks-pass',
      chain: 'bitcoin',
      actor: 'buyer',
      frame: {
        chain: chain({
          btcTip: 984,
          ckbTip: LOCK_BLOCK + 1764,
          medianTime: utc('2026-12-01T16:54:00Z'),
          spvHeight: 984,
          infoCellAt: utc('2026-12-01T16:53:30Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(1764), {
            prePayment: buyerChecks('spore', {
              orderConfirmations: 1764,
              blocksBeforeDeadline: 16,
              secondsBeforeFallback: 2_574_360,
              spvInfoCellAgeSeconds: 30,
              spvBlocksBehindTip: 0,
            }),
            payment: null,
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 984,
              infoCellAt: utc('2026-12-01T16:53:30Z'),
              stallOpensAt: utc('2026-12-04T16:53:30Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
      on: { pay: 'unconfirmed-at-deadline' },
    },
    {
      id: 'unconfirmed-at-deadline',
      chain: 'bitcoin',
      actor: 'miner',
      frame: {
        chain: chain({
          btcTip: 1000,
          ckbTip: LOCK_BLOCK + 2148,
          medianTime: utc('2026-12-01T17:58:00Z'),
          spvHeight: 1000,
          infoCellAt: utc('2026-12-01T17:57:40Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(2148), {
            prePayment: null,
            payment: sporePayment({
              minedAtHeight: null,
              phase: 'unconfirmed',
              proofHeight: null,
              spvHighestHeight: 1000,
              proofAvailable: false,
              canDeliver: false,
            }),
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 1000,
              infoCellAt: utc('2026-12-01T17:57:40Z'),
              stallOpensAt: utc('2026-12-04T17:57:40Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
    },
    {
      id: 'mined-after-deadline',
      chain: 'bitcoin',
      actor: 'miner',
      frame: {
        chain: chain({
          btcTip: 1002,
          ckbTip: LOCK_BLOCK + 2196,
          medianTime: utc('2026-12-01T18:06:00Z'),
          spvHeight: 1002,
          infoCellAt: utc('2026-12-01T18:05:40Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(2196), {
            prePayment: null,
            payment: minedLate(1002),
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 1002,
              infoCellAt: utc('2026-12-01T18:05:40Z'),
              stallOpensAt: utc('2026-12-04T18:05:40Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
    },
    {
      // A client cell that has seen 1006 was created in a block with timestamp
      // 18:23:10. CKB's median time has now reached 19:23:10.
      id: 'wait-over',
      chain: 'ckb',
      actor: 'clock',
      frame: {
        chain: chain({
          btcTip: 1023,
          ckbTip: LOCK_BLOCK + 2661,
          medianTime: utc('2026-12-01T19:23:30Z'),
          spvHeight: 1023,
          infoCellAt: utc('2026-12-01T19:21:00Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(2661), {
            prePayment: null,
            payment: minedLate(1023),
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 1023,
              clientCell: {
                seenHeight: 1006,
                createdAt: utc('2026-12-01T18:23:10Z'),
                opensAt: utc('2026-12-01T19:23:10Z'),
              },
              waitMet: true,
              infoCellAt: utc('2026-12-01T19:21:00Z'),
              stallOpensAt: utc('2026-12-04T19:21:00Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
      on: { reclaim: 'reclaimed' },
    },
    {
      id: 'reclaimed',
      chain: 'ckb',
      actor: 'seller',
      frame: {
        chain: chain({
          btcTip: 1024,
          ckbTip: LOCK_BLOCK + 2700,
          medianTime: utc('2026-12-01T19:30:00Z'),
          spvHeight: 1024,
          infoCellAt: utc('2026-12-01T19:28:30Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(consumedSporeOrder(2700, 'reclaimed', 'reclaim-spore-17-late'), {
            prePayment: null,
            payment: minedLate(1024),
            reclaim: null,
          }),
        ],
      },
    },
  ],
};
