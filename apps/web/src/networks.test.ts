import { expect, it } from 'vitest';
import { selectProfile } from './networks';
import { parseRoute, routeLink } from './mode';
it('isolates the three Bitcoin profiles and strips untrusted endpoint overrides', () => {
  const a = selectProfile('testnet'),
    b = selectProfile('testnet4'),
    c = selectProfile('mainnet');
  expect(a.network).toBe('Testnet3');
  expect(b.network).toBe('Testnet4');
  expect(c.network).toBe('Mainnet');
  expect(new Set([a.bitcoinGenesis, b.bitcoinGenesis, c.bitcoinGenesis]).size).toBe(3);
  for (const key of ['testnet4', 'mainnet'])
    expect(routeLink(parseRoute('?network=' + key + '&rpc=evil'))).toBe('?network=' + key + '&lang=zh-CN');
  expect(parseRoute('?network=mainnet&network=testnet').network).toBe('testnet');
});
