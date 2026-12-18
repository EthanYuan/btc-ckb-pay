export function txUrl(hash: string) {
  if (/^0x[0-9a-f]{64}$/.test(hash)) return 'https://pudge.explorer.nervos.org/transaction/' + hash;
  if (/^[0-9a-f]{64}$/.test(hash)) return 'https://blockstream.info/testnet/tx/' + hash;
  throw Error('Invalid transaction');
}
