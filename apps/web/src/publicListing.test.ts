import { expect, it } from 'vitest';
import { bitcoinPoint, parseOffer, listingAccess } from './listingInput';
const id = '12'.repeat(32);
const quote = {
  bitcoinGenesis: id,
  ckbGenesis: '0x' + id,
  txHash: '0x' + id,
  index: '0x0',
  blockHash: '0x' + id,
  psbt: '0x70736274ff00',
};
it('O-08 O-09 requires a plain outpoint and a bounded quote with no network endpoints', () => {
  expect(bitcoinPoint(id + ':1')).toEqual({ txid: id, vout: 1 });
  for (const input of [id + ':4294967296', id + ':01', '0x' + id + ':1', id + ':-1', id + ':1:2'])
    expect(() => bitcoinPoint(input)).toThrow();
  expect(parseOffer(JSON.stringify(quote))).toEqual(quote);
  for (const changed of [
    { ckbRpc: 'https://remote.invalid' },
    { psbt: '0x11' },
    { psbt: '0x70736274ff' + '00'.repeat(600000) },
    { blockHash: null },
    { index: '0x00' },
    { txHash: id },
    { bitcoinGenesis: '0x' + id },
  ])
    expect(() => parseOffer(JSON.stringify({ ...quote, ...changed }))).toThrow();
});
it('O-14 only registered test deployments enable new listings', () => {
  expect(listingAccess('Testnet3', true, false)).toEqual({ read: true, create: true, settle: true });
  expect(listingAccess('Testnet4', false, true)).toEqual({ read: true, create: false, settle: true });
  expect(listingAccess('Testnet3', false, false)).toEqual({ read: false, create: false, settle: false });
  for (const net of ['Mainnet', 'other'])
    expect(listingAccess(net, true, true)).toEqual({ read: true, create: false, settle: false });
});
