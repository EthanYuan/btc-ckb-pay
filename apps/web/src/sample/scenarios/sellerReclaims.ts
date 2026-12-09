/**
 * Scenario: nobody pays, and the seller takes the asset back.
 *
 * SPV stops for two days, which is short of the stall period in the order
 * (three days), then resumes. The seller reclaims through the wait.
 */
import { buyerChecks, chain, reclaimConditions, utc } from '../fixtures';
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
  sporeRecord,
} from './sporeOrder';

export const sellerReclaims: Scenario = {
  id: 'seller-reclaims',
  openedOn: sporeOutPoint,
  draft: sporeDraft,
  addressBook: sporeAddressBook,
  steps: [
    {
      id: 'unpaid-past-deadline',
      chain: 'bitcoin',
      actor: 'miner',
      frame: {
        chain: chain({
          btcTip: 1003,
          ckbTip: LOCK_BLOCK + 2223,
          medianTime: utc('2026-12-01T18:10:30Z'),
          spvHeight: 1003,
          infoCellAt: utc('2026-12-01T18:10:00Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(2223), {
            prePayment: buyerChecks(
              'spore',
              {
                orderConfirmations: 2223,
                blocksBeforeDeadline: -3,
                secondsBeforeFallback: 2_569_770,
                spvInfoCellAgeSeconds: 30,
                spvBlocksBehindTip: 0,
              },
              ['check-7'],
            ),
            payment: null,
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 1003,
              infoCellAt: utc('2026-12-01T18:10:00Z'),
              stallOpensAt: utc('2026-12-04T18:10:00Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
    },
    {
      // Two days later. SPV has not moved; the info cell of 18:10 on Dec 1 is still the live one.
      id: 'spv-stalled-two-days',
      chain: 'ckb',
      actor: 'clock',
      frame: {
        chain: chain({
          btcTip: 1723,
          ckbTip: LOCK_BLOCK + 19_500,
          medianTime: utc('2026-12-03T18:10:00Z'),
          spvHeight: 1003,
          infoCellAt: utc('2026-12-01T18:10:00Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(19_500), {
            prePayment: buyerChecks(
              'spore',
              {
                orderConfirmations: 19_500,
                blocksBeforeDeadline: -723,
                secondsBeforeFallback: 2_397_000,
                spvInfoCellAgeSeconds: 172_800,
                spvBlocksBehindTip: 720,
              },
              ['check-7', 'check-15'],
            ),
            payment: null,
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 1003,
              infoCellAt: utc('2026-12-01T18:10:00Z'),
              stallOpensAt: utc('2026-12-04T18:10:00Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
    },
    {
      // SPV resumes at 19:00:20 on Dec 3 and catches up in one update. That update
      // replaces the info cell and writes a client cell that has seen 1736.
      id: 'spv-resumes',
      chain: 'ckb',
      actor: 'spv',
      frame: {
        chain: chain({
          btcTip: 1736,
          ckbTip: LOCK_BLOCK + 19_806,
          medianTime: utc('2026-12-03T19:01:00Z'),
          spvHeight: 1736,
          infoCellAt: utc('2026-12-03T19:00:20Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(19_806), {
            prePayment: buyerChecks(
              'spore',
              {
                orderConfirmations: 19_806,
                blocksBeforeDeadline: -736,
                secondsBeforeFallback: 2_393_940,
                spvInfoCellAgeSeconds: 40,
                spvBlocksBehindTip: 0,
              },
              ['check-7'],
            ),
            payment: null,
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 1736,
              clientCell: {
                seenHeight: 1736,
                createdAt: utc('2026-12-03T19:00:20Z'),
                opensAt: utc('2026-12-03T20:00:20Z'),
              },
              infoCellAt: utc('2026-12-03T19:00:20Z'),
              stallOpensAt: utc('2026-12-06T19:00:20Z'),
              fallbackTime: FALLBACK,
            }),
          }),
        ],
      },
    },
    {
      // CKB's median time has reached 20:00:20. SPV kept updating meanwhile:
      // the live info cell is from 19:58:10.
      id: 'wait-over',
      chain: 'ckb',
      actor: 'clock',
      frame: {
        chain: chain({
          btcTip: 1751,
          ckbTip: LOCK_BLOCK + 20_164,
          medianTime: utc('2026-12-03T20:00:40Z'),
          spvHeight: 1751,
          infoCellAt: utc('2026-12-03T19:58:10Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(sporeOrder(20_164), {
            prePayment: buyerChecks(
              'spore',
              {
                orderConfirmations: 20_164,
                blocksBeforeDeadline: -751,
                secondsBeforeFallback: 2_390_360,
                spvInfoCellAgeSeconds: 150,
                spvBlocksBehindTip: 0,
              },
              ['check-7'],
            ),
            payment: null,
            reclaim: reclaimConditions({
              requiredHeight: DEADLINE_PLUS_DEPTH,
              spvHeight: 1751,
              clientCell: {
                seenHeight: 1736,
                createdAt: utc('2026-12-03T19:00:20Z'),
                opensAt: utc('2026-12-03T20:00:20Z'),
              },
              waitMet: true,
              infoCellAt: utc('2026-12-03T19:58:10Z'),
              stallOpensAt: utc('2026-12-06T19:58:10Z'),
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
          btcTip: 1752,
          ckbTip: LOCK_BLOCK + 20_196,
          medianTime: utc('2026-12-03T20:06:00Z'),
          spvHeight: 1752,
          infoCellAt: utc('2026-12-03T20:04:00Z'),
        }),
        draftChecks: null,
        orders: [
          sporeRecord(consumedSporeOrder(20_196, 'reclaimed', 'reclaim-spore-17'), {
            prePayment: null,
            payment: null,
            reclaim: null,
          }),
        ],
      },
    },
  ],
};
