import type { Replay, View } from '../mode';
import type { OrderInput } from '../page/decisions';
import { ScenarioPlayer } from '../sample/player';
import { createSampleClient } from '../sample/sampleClient';
import type { Scenario } from '../sample/scenario';
import { scenarios } from '../sample/scenarios';
import { directPayment } from '../sample/scenarios/directPayment';
import { paymentRequest } from '../sample/scenarios/paymentRequest';
import artwork from './beyond-the-tide.png';

export function createRun(scenario: Scenario, step?: string) {
  const player = new ScenarioPlayer(scenario);
  if (step) player.goTo(scenario.steps.findIndex((s) => s.id === step));
  return { player, client: createSampleClient(player) };
}
export type Run = ReturnType<typeof createRun>;
export function createPractice(): Record<View, Run> {
  return { art: createRun(directPayment, 'checks-pass'), request: createRun(paymentRequest, 'checks-pass') };
}
export function findReplay(replay?: Replay) {
  const match = scenarios.find((s) => s.id === replay?.id);
  return match ? createRun(match, replay?.step) : null;
}

export function orderInput({ player, client }: Run): OrderInput {
  const { scenario, step } = player;
  const jump = (id: string) => player.goTo(scenario.steps.findIndex((s) => s.id === id));
  const request = scenario.draft.goods.kind === 'paymentRequest';
  return {
    client,
    draft: scenario.draft,
    outPoint: step.openedOn ?? scenario.openedOn,
    artwork: request ? undefined : { src: artwork, edition: 'Spore #17', zh: '潮汐之外', en: 'Beyond the Tide' },
    simulation: {
      next: () => player.next(),
      restart: () => player.restart(),
      previousRequest: request ? () => jump('reclaimed-request') : undefined,
      currentReceipt: request ? () => jump('receipt') : undefined,
      event: step.id === 'spv-stalled-two-days' ? 'stall' : step.id === 'spv-resumes' ? 'resume' : undefined,
    },
  };
}
