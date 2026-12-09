import { expect, it } from 'vitest';
import { pointOf, walletChain, memoryJournal } from './session';
it('refuses mismatched wallet chains and overflowing indices', () => {
  expect(walletChain('Testnet3', 'BITCOIN_TESTNET')).toBe(true);
  expect(walletChain('Testnet4', 'BITCOIN_TESTNET4')).toBe(true);
  for (const name of ['Mainnet', 'Testnet3', 'invalid'])
    expect(walletChain(name, 'BITCOIN_TESTNET4')).toBe(false);
  const id = '0x' + '12'.repeat(32);
  expect(pointOf(id + ':4294967295').index).toBe(4294967295n);
  for (const key of [':4294967296', ':-1', ':01', ':0:0', '']) expect(() => pointOf(id + key)).toThrow();
});
it('keeps each imported recovery bundle in its own session', () => {
  const a = memoryJournal(),
    b = memoryJournal();
  a.setItem('order', 'secret');
  expect(b.getItem('order')).toBeNull();
  expect(a.getItem('order')).toBe('secret');
});
