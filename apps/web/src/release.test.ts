import { afterEach, expect, it, vi } from 'vitest';
import { selectProfile } from './networks';
import { parseRoute, routeLink } from './mode';

afterEach(() => vi.unstubAllEnvs());

it('enables only the published Testnet3 locks in the testnet3 build', () => {
  vi.stubEnv('MODE', 'testnet3');
  const deployment = selectProfile('testnet').deployment;
  expect(deployment?.order.cellDep.out_point.index).toBe('0x0');
  expect(deployment?.htlc?.cellDep.out_point.index).toBe('0x1');
  expect(deployment?.order.cellDep.out_point.tx_hash).toBe(deployment?.htlc?.cellDep.out_point.tx_hash);
  expect(deployment?.spv.proofRpc).toMatch(/^https:/);
  expect(selectProfile('mainnet').deployment).toBeNull();
  expect(selectProfile('testnet4').deployment).toBeNull();
});

it('keeps replay links out of a published payment session', () => {
  vi.stubEnv('MODE', 'testnet3');
  const route = parseRoute('?mode=playground&replay=old&lang=en&view=request');
  expect(route.mode).toBe('testnet');
  expect(routeLink(route)).toBe('?lang=en&view=request');
});
