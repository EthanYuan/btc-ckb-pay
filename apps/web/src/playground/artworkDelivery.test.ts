import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Language } from '../mode';
import { Checkout } from '../page/Checkout';
import { readPage } from '../page/usePageData';
import { sporeDraft } from '../sample/scenarios/sporeOrder';
import { findReplay, orderInput } from './session';

async function checkout(step: string, lang: Language = 'en', id = 'direct-payment') {
  const input = orderInput(findReplay({ id, step })!);
  const data = await readPage(input.client, input.outPoint, input.draft);
  return renderToStaticMarkup(createElement(Checkout, { ...input, data, lang }));
}

describe('Artwork delivery from a Bitcoin payment', () => {
  it('D-72 shows the seller paid and the artwork locked before the proof is available', async () => {
    const waiting = await checkout('waiting-for-proof');
    expect(waiting).toContain('Seller received 0.002 BTC');
    expect(waiting).toContain('Beyond the Tide is locked in the order');
    expect(waiting).toContain('One more block');
    expect(waiting).not.toContain('data-do="deliver"');
  });

  it('D-01 keeps the same recipient when anyone submits proof without the seller', async () => {
    const ready = await checkout('deliver-now');
    expect(ready).toContain('Seller received 0.002 BTC');
    expect(ready).toContain('Beyond the Tide is locked in the order');
    expect(ready).toContain('Anyone can submit the proof');
    expect(ready).toContain('The seller can be offline');
    expect(ready).toContain('data-do="deliver"');
    const delivered = await checkout('delivered');
    expect(delivered).toContain('Seller received 0.002 BTC');
    expect(delivered).toContain('Beyond the Tide moved to your address');
    expect(delivered).not.toContain('locked in the order');
    expect(delivered).not.toContain('data-do="deliver"');
    const address = sporeDraft.terms.recipientLock!.address;
    for (const view of [ready, delivered]) expect(view).toContain(address);
  });

  it('D-01 distinguishes payment, proof and delivery in Chinese', async () => {
    const waiting = await checkout('waiting-for-proof', 'zh-CN');
    expect(waiting).toContain('卖家已收到 0.002 BTC');
    expect(waiting).toContain('《潮汐之外》仍锁在订单中');
    const ready = await checkout('deliver-now', 'zh-CN');
    expect(ready).toContain('卖家离线也能交付');
    expect(ready).toContain('无需卖家再次签名');
    expect(ready).toContain('订单指定的买家');
    expect(ready).not.toContain('作品已到账');
    expect(await checkout('delivered', 'zh-CN')).toContain('《潮汐之外》已转到你的地址');
  });

  it('D-72 keeps the reclaim warning visible while the artwork is locked', async () => {
    const urgent = await checkout('latest-safe-moment');
    expect(urgent).toContain('19:20:05');
    expect(urgent).toContain('Beyond the Tide is locked in the order');
    expect(urgent).not.toContain('The seller can be offline');
  });

  it('D-02 / D-32 keeps requests, unconfirmed payments, late payments and reclaims separate', async () => {
    for (const [id, step] of [
      ['direct-payment', 'checks-pass'],
      ['payment-request', 'deliver-now'],
      ['payment-request', 'receipt'],
      ['late-payment', 'unconfirmed-at-deadline'],
      ['late-payment', 'mined-after-deadline'],
      ['late-payment', 'reclaimed'],
      ['seller-reclaims', 'reclaimed'],
    ] as const) {
      const view = await checkout(step, 'en', id);
      expect(view).not.toContain('Seller received 0.002 BTC');
      expect(view).not.toContain('locked in the order');
      expect(view).not.toContain('moved to your address');
    }
  });
});
