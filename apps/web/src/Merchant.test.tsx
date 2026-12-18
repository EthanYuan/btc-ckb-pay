import { it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Merchant, type State } from './Merchant';
import { txUrl } from './txUrl';
import { acceptsBitcoin } from './session';
const hash = 'a'.repeat(64);
it('D-01 D-54 H-19 A-01 shows four paths, available artwork, buyer and linked receipts', () => {
  const state = {
    network: 'Testnet3',
    seller: { bitcoin: 'tb1qabc', ckb: 'ckt1qxyz' },
    inventory: [
      {
        name: 'Ridge 01',
        id: '1',
        hash: '0x' + hash,
        index: 0,
        img: 'AA',
        offers: { B1: [{ buyer: 'payer', price: 610, id: 'bid' }] },
      },
      { id: '2', name: 'Ridge 02', hash: '0x' + hash },
    ],
    orders: [
      {
        number: 1,
        asset: '2',
        method: 'B1',
        status: 'pay',
        buyer: 'payer',
        price: 600,
        txs: { lock: '0x' + hash, pay: hash },
      },
    ],
    round: 1,
  } as unknown as State;
  for (const lang of ['zh-CN', 'en'] as const) {
    const html = renderToStaticMarkup(<Merchant lang={lang} initial={state} />);
    for (const token of [
      'B1',
      'B2',
      'B3',
      'B4',
      'Ridge 01',
      '610',
      'Ridge 02',
      txUrl('0x' + hash),
      txUrl(hash),
    ])
      expect(html).toContain(token);
    expect(html).toContain('disabled');
  }
  expect(() => txUrl('javascript:foo')).toThrow();
});
it('D-01 only admits BTC signers on the selected testnet', () => {
  expect(acceptsBitcoin('Testnet3', { type: 'BTC', network: 'btcTestnet' })).toBe(true);
  for (const network of ['btc', 'btcTestnet4', undefined])
    expect(acceptsBitcoin('Testnet3', { type: 'BTC', network })).toBe(false);
  expect(acceptsBitcoin('Testnet3', { type: 'CKB', network: 'btcTestnet' })).toBe(false);
  expect(acceptsBitcoin('Mainnet', { type: 'BTC', network: 'btcTestnet' })).toBe(false);
});
