import { ccc } from '@ckb-ccc/core';
export const pointOf = (s: string) => {
  const m = /^(0x[a-f0-9]{64}):(0|[1-9][0-9]{0,9})$/i.exec(s.trim());
  if (!m || Number(m[2]) > 0xffffffff) throw Error('Invalid CKB outpoint');
  return ccc.OutPoint.from({ txHash: m[1]!, index: Number(m[2]) });
};
export function walletChain(network: string, chain: string) {
  return (
    (network === 'Testnet3' && chain === 'BITCOIN_TESTNET') ||
    (network === 'Testnet4' && chain === 'BITCOIN_TESTNET4')
  );
}
export function memoryJournal() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
  };
}

export function acceptsBitcoin(network: string, signer: { type: string; network?: string }) {
  return (
    signer.type === 'BTC' &&
    ((network === 'Testnet3' && signer.network === 'btcTestnet') ||
      (network === 'Testnet4' && signer.network === 'btcTestnet4'))
  );
}
