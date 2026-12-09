import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { scenarios } from '../sample/scenarios';
import { createRun, createPractice, orderInput, findReplay } from './session';
import { readPage } from '../page/usePageData';
import { Checkout } from '../page/Checkout';
import { canStartPayment } from '../page/decisions';
import { stepNames } from './labels';

describe('Practice and replay', () => {
  it('retains separate orders across tab switches and an independent replay', async () => {
    const practice = createPractice();
    const run = practice.art;
    expect(run.player.step.id).toBe('checks-pass');
    const point = orderInput(run).outPoint;
    await run.client.pay(point, { reclaimConditionsConfirmed: true });
    const replay = findReplay({ id: 'direct-payment', step: 'waiting-for-proof' })!;
    replay.player.next();
    await replay.client.deliver(point);
    expect(replay.player.step.id).toBe('delivered');
    expect(run.player.step.id).toBe('waiting-for-proof');
    expect(practice.request.player.step.id).toBe('checks-pass');
    expect(createPractice().art.player.step.id).toBe('checks-pass');
  });
  it('rejects an unknown replay and starts an unknown step at the beginning', () => {
    expect(findReplay({ id: 'unknown' })).toBeNull();
    expect(findReplay({ id: 'late-payment', step: 'toString' })?.player.index).toBe(0);
  });
  it('检-10 requires explicit confirmation, a payable live order and its instruction', async () => {
    const run = createPractice().art;
    const { client, outPoint, draft } = orderInput(run);
    const data = await readPage(client, outPoint, draft);
    expect(canStartPayment(data, false)).toBe(false);
    expect(canStartPayment(data, true)).toBe(true);
    expect(canStartPayment({ ...data, instruction: null }, true)).toBe(false);
    expect(canStartPayment({ ...data, order: null }, true)).toBe(false);
    for (const state of ['delivered', 'reclaimed'] as const) {
      expect(canStartPayment({ ...data, order: { ...data.order!, state } }, true)).toBe(false);
    }
    expect(canStartPayment({ ...data, prePayment: { ...data.prePayment!, canPay: false } }, true)).toBe(false);
    await client.pay(outPoint, { reclaimConditionsConfirmed: true });
    const paid = await readPage(client, outPoint, draft);
    expect(canStartPayment({ ...data, payment: paid.payment }, true)).toBe(false);
  });
  for (const story of scenarios) {
    for (const step of story.steps) {
      it(story.id + ' / ' + step.id + ' renders from the public client in both languages', async () => {
        const run = createRun(story, step.id);
        const input = orderInput(run);
        const data = await readPage(input.client, input.outPoint, input.draft);
        expect(stepNames[step.id]).toBeDefined();
        for (const lang of ['en', 'zh-CN'] as const) {
          const page = renderToStaticMarkup(createElement(Checkout, { ...input, data, lang }));
          expect(page).toContain('<h1');
          expect(page).not.toMatch(/undefined|NaN|\[object Object\]/);
          expect(page.includes('data-do="pay"')).toBe(run.player.can('pay'));
          expect(page.includes('data-do="deliver"')).toBe(run.player.can('deliver'));
          expect(page.includes('data-do="reclaim"')).toBe(run.player.can('reclaim'));
          expect(page.includes('data-do="lockOrder"')).toBe(run.player.can('lockOrder'));
          if (step.id === 'reclaimed-request') expect(page).toContain('INV-2026-1117');
          if (step.id === 'latest-safe-moment') expect(page).toContain('19:20:05');
        }
      });
    }
  }
});
