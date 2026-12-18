import { connectProfile, type Manifest } from '../../../pay-sdk/dist/index.js';
import testnet from '../../../deployments/testnet.json';
import four from '../../../deployments/testnet4.json';
import mainnet from '../../../deployments/mainnet.json';
import a from '../../../config/pay.testnet.json';
import b from '../../../config/pay.testnet4.json';
import c from '../../../config/pay.mainnet.json';
import liveManifest from '../../../deployments/testnet3-v0/testnet.json';
import liveNodes from '../../../deployments/testnet3-v0/pay.testnet.json';

export type Network = 'testnet' | 'testnet4' | 'mainnet';
export function selectProfile(key: Network = 'testnet') {
  if (import.meta.env.MODE === 'testnet3' && key === 'testnet') {
    return connectProfile(liveManifest as Manifest, liveNodes);
  }
  const [m, n] = ({ testnet: [testnet, a], testnet4: [four, b], mainnet: [mainnet, c] } as const)[key];
  return connectProfile(m as Manifest, n);
}
