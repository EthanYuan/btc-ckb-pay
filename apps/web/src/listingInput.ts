import type { SignedListing } from '../../../pay-sdk/dist/index.js';
export function bitcoinPoint(value: string) {
  const match = /^([0-9a-f]{64}):(0|[1-9][0-9]{0,9})$/.exec(value.trim());
  if (!match || Number(match[2]) > 0xffffffff) throw Error('Expected Bitcoin txid:vout');
  return { txid: match[1]!, vout: Number(match[2]) };
}
export function parseOffer(raw: string): SignedListing {
  if (raw.length > 1100000) throw Error('Offer too large');
  const q = JSON.parse(raw);
  const hash = /^0x[0-9a-f]{64}$/;
  if (
    !q ||
    Object.keys(q).sort().join(',') !== 'bitcoinGenesis,blockHash,ckbGenesis,index,psbt,txHash' ||
    ![q.txHash, q.ckbGenesis, q.blockHash].every((v) => typeof v === 'string' && hash.test(v)) ||
    typeof q.bitcoinGenesis !== 'string' ||
    !/^[0-9a-f]{64}$/.test(q.bitcoinGenesis) ||
    typeof q.index !== 'string' ||
    !/^0x(0|[1-9a-f][0-9a-f]{0,7})$/.test(q.index) ||
    typeof q.psbt !== 'string' ||
    !/^0x70736274ff([0-9a-f]{2})+$/.test(q.psbt)
  )
    throw Error('Invalid public offer');
  return q;
}
export function listingAccess(network: string, current: boolean, previous: boolean) {
  const test = network === 'Testnet3' || network === 'Testnet4';
  return { read: current || previous, create: test && current, settle: test && (current || previous) };
}
