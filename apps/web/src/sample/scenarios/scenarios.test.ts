/**
 * The scenarios are written out by hand: every outcome in a frame is a value
 * someone typed. These tests play each scenario through and check that the
 * typed values agree with each other and with the design doc's arithmetic,
 * so that the page never shows a frame that contradicts itself.
 */
import { describe, expect, it } from 'vitest';
import { stepText } from '../../playground/scriptText';
import {
  REQUIRED_BLOCKS_BEFORE_DEADLINE,
  REQUIRED_CONFIRMATIONS,
} from '../fixtures';
import { ScenarioPlayer } from '../player';
import { outPointKey, type ActionKind, type OrderRecord, type Scenario, type Step } from '../scenario';
import { directPayment } from './directPayment';
import { scenarios } from './index';
import { latePayment } from './latePayment';
import { paymentRequest } from './paymentRequest';
import { sellerReclaims } from './sellerReclaims';

const SEVEN_DAYS = 7 * 24 * 60 * 60;
const TWO_HOURS = 2 * 60 * 60;

function opened(scenario: Scenario, step: Step): OrderRecord | undefined {
  const key = outPointKey(step.openedOn ?? scenario.openedOn);
  return step.frame.orders.find((record) => outPointKey(record.order.outPoint) === key);
}

/** The actions the page would offer, judging by the data in the frame alone. */
function offeredByData(scenario: Scenario, step: Step): ActionKind[] {
  const record = opened(scenario, step);
  const actions: ActionKind[] = [];
  if (!record) {
    if (step.frame.draftChecks?.canLock) {
      actions.push('lockOrder');
    }
    return actions;
  }
  if (record.order.state !== 'live') {
    return actions;
  }
  if (record.payment === null && record.prePayment?.canPay) {
    actions.push('pay');
  }
  if (record.payment?.canDeliver) {
    actions.push('deliver');
  }
  const reclaim = record.reclaim;
  if (reclaim && (reclaim.wait.met || reclaim.stall.met || reclaim.fallback.met)) {
    actions.push('reclaim');
  }
  return actions.sort();
}

function failed(record: OrderRecord): string[] {
  return (record.prePayment?.results ?? []).filter((result) => result.outcome === 'fail').map((result) => result.id);
}

describe.each(scenarios.map((scenario) => [scenario.id, scenario] as const))('scenario %s', (_id, scenario) => {
  it('has a title and a narration for every step', () => {
    for (const step of scenario.steps) {
      const text = stepText(scenario.id, step.id);
      expect(text?.title, `${step.id} title`).toBeTruthy();
      expect(text?.text, `${step.id} text`).toBeTruthy();
    }
  });

  it('plays from the first step to the last with Next alone', () => {
    const player = new ScenarioPlayer(scenario);
    const seen = [player.step.id];
    while (player.next()) {
      seen.push(player.step.id);
    }
    expect(seen).toEqual(scenario.steps.map((step) => step.id));
    expect(player.atEnd).toBe(true);
  });

  it('reaches the last step when every offered action is taken', () => {
    const player = new ScenarioPlayer(scenario);
    for (let guard = 0; !player.atEnd && guard < 50; guard += 1) {
      const action = (Object.keys(player.step.on ?? {}) as ActionKind[])[0];
      if (action) {
        player.perform(action);
      } else {
        player.next();
      }
    }
    expect(player.atEnd).toBe(true);
  });

  it('offers at each step exactly the actions its data allows', () => {
    for (const step of scenario.steps) {
      expect(Object.keys(step.on ?? {}).sort(), step.id).toEqual(offeredByData(scenario, step));
    }
  });

  it('shows a page that has an order or a draft at every step', () => {
    for (const step of scenario.steps) {
      const record = opened(scenario, step);
      expect(record !== undefined || step.frame.draftChecks !== null, step.id).toBe(true);
    }
  });

  it('writes reclaim conditions that agree with the terms, the chain and CKB median time (取-1)', () => {
    for (const step of scenario.steps) {
      const { chain } = step.frame;
      const now = chain.ckb.medianTime;
      for (const { order, reclaim } of step.frame.orders) {
        expect(reclaim === null, `${step.id}: conditions exist exactly while the cell is live`).toBe(
          order.state !== 'live',
        );
        if (reclaim === null) {
          continue;
        }
        const { terms } = order;
        const { wait, stall, fallback } = reclaim;

        // After the wait: a client cell that has seen D + c, then W by CKB median time.
        expect(wait.requiredHeight, step.id).toBe(terms.payDeadlineHeight + terms.minDepth);
        expect(wait.spvHighestHeight, step.id).toBe(chain.spv.highestHeight);
        expect(wait.clientCell !== null, `${step.id}: a client cell exists once SPV has seen D + c`).toBe(
          chain.spv.highestHeight >= wait.requiredHeight,
        );
        if (wait.clientCell) {
          expect(wait.clientCell.seenHeight, step.id).toBeGreaterThanOrEqual(wait.requiredHeight);
          expect(wait.clientCell.opensAt, step.id).toBe(
            wait.clientCell.createdBlockTimestamp + terms.reclaimWaitSeconds,
          );
        }
        expect(wait.met, `${step.id}: wait met`).toBe(wait.clientCell !== null && now >= wait.clientCell.opensAt);

        // SPV stalled: the live info cell has existed for the whole stall period.
        expect(stall.infoCellCreatedBlockTimestamp, step.id).toBe(chain.spv.infoCellCreatedBlockTimestamp);
        expect(stall.stallSeconds, step.id).toBe(terms.reclaimStallSeconds);
        expect(stall.opensAt, step.id).toBe(stall.infoCellCreatedBlockTimestamp + terms.reclaimStallSeconds);
        expect(stall.met, `${step.id}: stall met`).toBe(now >= stall.opensAt);

        // Fallback: F.
        expect(fallback.time, step.id).toBe(terms.reclaimFallbackTime);
        expect(fallback.met, `${step.id}: fallback met`).toBe(now >= fallback.time);
      }
    }
  });

  it('writes a payment status that agrees with the heights (交-3, D-72)', () => {
    for (const step of scenario.steps) {
      const { chain } = step.frame;
      for (const { order, payment } of step.frame.orders) {
        if (payment === null) {
          continue;
        }
        const { terms } = order;
        const required = terms.payDeadlineHeight + terms.minDepth;
        const label = `${step.id}/${payment.phase}`;

        expect(payment.amountSats, label).toBe(terms.amountSats);
        expect(payment.deliveryConfirmed, label).toBe(order.state === 'delivered');
        expect(payment.canDeliver, label).toBe(
          payment.phase === 'deliverNow' || payment.phase === 'deliverBeforeLatestSafeMoment',
        );

        if (payment.minedAtHeight === null) {
          expect(payment.phase, label).toBe('unconfirmed');
          expect(payment.proofHeight, label).toBeNull();
          continue;
        }
        expect(payment.proofHeight, label).toBe(payment.minedAtHeight + terms.minDepth);
        expect(payment.minedAtHeight > terms.payDeadlineHeight, label).toBe(payment.phase === 'minedAfterDeadline');
        if (order.state === 'live') {
          expect(payment.spvHighestHeight, label).toBe(chain.spv.highestHeight);
        }

        switch (payment.phase) {
          case 'waitingForProof':
            expect(payment.spvHighestHeight, label).toBeLessThan(payment.minedAtHeight + terms.minDepth);
            expect(payment.proofAvailable, label).toBe(false);
            expect(payment.latestSafeMoment, label).toBeNull();
            break;
          case 'deliverNow':
            expect(payment.spvHighestHeight, label).toBeGreaterThanOrEqual(payment.minedAtHeight + terms.minDepth);
            expect(payment.spvHighestHeight, label).toBeLessThan(required);
            expect(payment.proofAvailable, label).toBe(true);
            expect(payment.latestSafeMoment, label).toBeNull();
            break;
          case 'deliverBeforeLatestSafeMoment': {
            expect(payment.spvHighestHeight, label).toBeGreaterThanOrEqual(required);
            expect(payment.proofAvailable, label).toBe(true);
            const moment = payment.latestSafeMoment;
            expect(moment, label).not.toBeNull();
            if (moment) {
              // The earlier of M₁ + W and F.
              const byWait = moment.m1 + terms.reclaimWaitSeconds;
              expect(moment.time, label).toBe(Math.min(byWait, terms.reclaimFallbackTime));
              expect(moment.basis, label).toBe(byWait <= terms.reclaimFallbackTime ? 'wait' : 'fallback');
            }
            break;
          }
          case 'minedAfterDeadline':
            expect(payment.proofAvailable, label).toBe(false);
            break;
          default:
            break;
        }
      }
    }
  });

  it('writes pre-payment facts and outcomes that agree with the frame (检-1, 检-7, 检-15)', () => {
    for (const step of scenario.steps) {
      const { chain } = step.frame;
      const now = chain.ckb.medianTime;
      for (const record of step.frame.orders) {
        const { order, prePayment } = record;
        if (order.state === 'live') {
          expect(order.confirmations, step.id).toBe(chain.ckb.tipNumber - order.createdIn.blockNumber);
        }
        if (prePayment === null) {
          continue;
        }
        const { facts } = prePayment;
        expect(prePayment.subject, step.id).toBe(order.goods.kind);
        expect(facts.orderConfirmations, step.id).toBe(order.confirmations);
        expect(facts.blocksBeforeDeadline, step.id).toBe(order.terms.payDeadlineHeight - chain.bitcoin.tipHeight);
        expect(facts.secondsBeforeFallback, step.id).toBe(order.terms.reclaimFallbackTime - now);
        expect(facts.spvInfoCellAgeSeconds, step.id).toBe(now - chain.spv.infoCellCreatedBlockTimestamp);
        expect(facts.spvBlocksBehindTip, step.id).toBe(chain.bitcoin.tipHeight - chain.spv.highestHeight);

        const stops = failed(record);
        expect(stops.includes('check-1'), `${step.id} 检-1`).toBe(facts.orderConfirmations < REQUIRED_CONFIRMATIONS);
        expect(stops.includes('check-7'), `${step.id} 检-7`).toBe(
          facts.blocksBeforeDeadline < REQUIRED_BLOCKS_BEFORE_DEADLINE || facts.secondsBeforeFallback < SEVEN_DAYS,
        );
        expect(stops.includes('check-15'), `${step.id} 检-15`).toBe(
          facts.spvInfoCellAgeSeconds > TWO_HOURS || facts.spvBlocksBehindTip > 6,
        );
        expect(prePayment.canPay, step.id).toBe(stops.length === 0);
      }
    }
  });
});

describe('direct payment', () => {
  const phases = directPayment.steps.map((step) => opened(directPayment, step)?.payment?.phase ?? null);

  it('makes the buyer wait until the order cell has 24 CKB confirmations (检-1)', () => {
    const waiting = opened(directPayment, directPayment.steps[1] as Step);
    const ready = opened(directPayment, directPayment.steps[2] as Step);
    expect(waiting?.order.confirmations).toBe(9);
    expect(waiting && failed(waiting)).toEqual(['check-1']);
    expect(ready?.order.confirmations).toBeGreaterThanOrEqual(REQUIRED_CONFIRMATIONS);
    expect(ready?.prePayment?.canPay).toBe(true);
    expect(ready?.prePayment?.results).toHaveLength(15);
  });

  it('goes through the three states after paying in order, then delivers (D-72)', () => {
    expect(phases).toEqual([
      null,
      null,
      null,
      'waitingForProof',
      'deliverNow',
      'deliverBeforeLatestSafeMoment',
      'delivered',
    ]);
  });

  it('uses the heights of case D-72: D 1000, payment at 980, c 6, SPV sees 985, 986, 1006', () => {
    const afterPaying = directPayment.steps.slice(3, 6).map((step) => opened(directPayment, step));
    expect(afterPaying.map((record) => record?.payment?.spvHighestHeight)).toEqual([985, 986, 1006]);
    for (const record of afterPaying) {
      expect(record?.order.terms.payDeadlineHeight).toBe(1000);
      expect(record?.order.terms.minDepth).toBe(6);
      expect(record?.payment?.minedAtHeight).toBe(980);
      expect(record?.payment?.proofHeight).toBe(986);
    }
  });

  it('keeps the fallback time and the stall condition available in all three states', () => {
    for (const step of directPayment.steps.slice(3, 6)) {
      const reclaim = opened(directPayment, step)?.reclaim;
      expect(reclaim?.fallback.time, step.id).toBeGreaterThan(0);
      expect(reclaim?.stall.opensAt, step.id).toBeGreaterThan(step.frame.chain.ckb.medianTime);
    }
  });

  it('shows a latest safe moment only in the third state, counted from M₁ and not from the client cell', () => {
    const third = opened(directPayment, directPayment.steps[5] as Step);
    const moment = third?.payment?.latestSafeMoment;
    const cell = third?.reclaim?.wait.clientCell;
    expect(moment?.basis).toBe('wait');
    // M₁ is earlier than the timestamp of the block that created the client cell,
    // so the buyer's moment comes before the moment a reclaim through that cell opens.
    expect(moment && cell && moment.m1 < cell.createdBlockTimestamp).toBe(true);
    expect(moment && cell && moment.time < cell.opensAt).toBe(true);
  });

  it('delivers at once when the page submits the proof in the second state', () => {
    const player = new ScenarioPlayer(directPayment);
    player.goTo(4);
    player.perform('deliver');
    expect(player.step.id).toBe('delivered');
  });
});

describe('payment request', () => {
  const first = opened(paymentRequest, paymentRequest.steps[1] as Step);

  it('is an order with no payer set and both locks the payee’s (design §2.7)', () => {
    const terms = paymentRequest.draft.terms;
    expect(paymentRequest.draft.goods.kind).toBe('paymentRequest');
    expect(terms.payerPkh).toBeNull();
    expect(terms.recipientLock).toEqual(terms.refundLock);
  });

  it('runs every check and marks 检-6 as not applicable', () => {
    const results = first?.prePayment?.results ?? [];
    expect(results).toHaveLength(15);
    expect(results.filter((result) => result.outcome === 'notApplicable').map((result) => result.id)).toEqual([
      'check-6',
    ]);
    expect(first?.prePayment?.canPay).toBe(true);
  });

  it('ends with a receipt for the paid request and none for the reclaimed one', () => {
    const paid = opened(paymentRequest, paymentRequest.steps[3] as Step);
    const reclaimed = opened(paymentRequest, paymentRequest.steps[4] as Step);
    expect(paid?.order.consumedBy?.witness).toBe('PayProof');
    expect(paid?.receipt.result).toBe('receipt');
    expect(reclaimed?.order.consumedBy?.witness).toBe('Reclaim');
    expect(reclaimed?.receipt.result).toBe('reclaimed');
    expect(reclaimed?.order.outPoint).not.toEqual(paid?.order.outPoint);
  });
});

describe('seller reclaims', () => {
  const records = sellerReclaims.steps.map((step) => opened(sellerReclaims, step));

  it('shows all three conditions at every step before the reclaim', () => {
    for (const record of records.slice(0, 4)) {
      expect(record?.reclaim).not.toBeNull();
    }
  });

  it('does not count a two-day stall when the order asks for three days', () => {
    const step = sellerReclaims.steps[1] as Step;
    const stall = records[1]?.reclaim?.stall;
    const elapsed = step.frame.chain.ckb.medianTime - (stall?.infoCellCreatedBlockTimestamp ?? 0);
    expect(elapsed).toBe(2 * 24 * 60 * 60);
    expect(stall?.stallSeconds).toBe(3 * 24 * 60 * 60);
    expect(stall?.met).toBe(false);
    expect(records[1] && failed(records[1])).toEqual(['check-7', 'check-15']);
  });

  it('starts the stall period over when SPV resumes', () => {
    const before = records[1]?.reclaim?.stall;
    const after = records[2]?.reclaim?.stall;
    expect(after && before && after.infoCellCreatedBlockTimestamp > before.infoCellCreatedBlockTimestamp).toBe(true);
    expect(after && before && after.opensAt > before.opensAt).toBe(true);
    expect(after?.met).toBe(false);
  });

  it('reclaims through the wait, with the other two conditions still not met', () => {
    const reclaim = records[3]?.reclaim;
    expect([reclaim?.wait.met, reclaim?.stall.met, reclaim?.fallback.met]).toEqual([true, false, false]);
    expect(records[4]?.order.consumedBy?.witness).toBe('Reclaim');
    expect(records.every((record) => record?.payment === null)).toBe(true);
  });
});

describe('late payment', () => {
  const records = latePayment.steps.map((step) => opened(latePayment, step));

  it('passes 检-7 with 16 blocks to spare and is still mined after D', () => {
    expect(records[0]?.prePayment?.facts.blocksBeforeDeadline).toBe(16);
    expect(records[0]?.prePayment?.canPay).toBe(true);
    expect(records[2]?.payment?.minedAtHeight).toBe(1002);
    expect(records[2]?.order.terms.payDeadlineHeight).toBe(1000);
  });

  it('never lets the late payment deliver', () => {
    expect(records.some((record) => record?.payment?.canDeliver)).toBe(false);
    expect(latePayment.steps.some((step) => step.on?.deliver)).toBe(false);
  });

  it('ends with the seller reclaiming while the payment stays where it is', () => {
    const last = records[4];
    expect(last?.order.consumedBy?.witness).toBe('Reclaim');
    expect(last?.payment?.phase).toBe('minedAfterDeadline');
    expect(last?.receipt.result).toBe('reclaimed');
  });
});
