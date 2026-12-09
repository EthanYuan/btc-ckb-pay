import { describe, expect, it } from 'vitest';
import { parseRoute, routeLink } from './mode';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { App } from './App';

describe('Testnet isolation', () => {
  it.each([
    '',
    '?mode=demo',
    '?mode=PLAYGROUND',
    '?mode=playground&mode=testnet',
    '?mode=testnet&mode=playground',
    '?replay=late-payment&step=reclaimed',
    '?scenario=payment-request',
    '?mode=playground&mode=playground',
  ])('keeps %s on testnet without a checkout', (search) => {
    const route = parseRoute(search);
    expect(route.mode).toBe('testnet');
    expect(route.replay).toBeUndefined();
    const page = renderToStaticMarkup(createElement(App, { initial: route }));
    expect(page).toContain('Pay with Bitcoin');
    expect(page).toContain('data-mode="testnet"');
    expect(page).not.toMatch(/INV-2026|Spore 17|200,000|tb1|beyond-the-tide|data-do="pay"/);
  });
  it('leaves a replay without forwarding its step, order, wallet or redirect', () => {
    const route = parseRoute(
      '?mode=playground&lang=en&theme=light&view=request&replay=late-payment&step=reclaimed&wallet=1&order=2&redirect=foo',
    );
    expect(route.mode).toBe('playground');
    expect(routeLink({ ...route, mode: 'testnet' })).toBe('?lang=en&theme=light&view=request');
    expect(parseRoute(routeLink(route))).toEqual(route);
  });
  it('reads an old demo scenario only with explicit Playground opt-in', () => {
    expect(parseRoute('?mode=playground&scenario=late-payment&step=reclaimed').replay).toEqual({
      id: 'late-payment',
      step: 'reclaimed',
    });
  });
});
