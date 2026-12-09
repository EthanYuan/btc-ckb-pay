import { describe, expect, it, vi } from 'vitest';
import { chain, sampleOutPoint } from './fixtures';
import { ScenarioPlayer, ScriptError } from './player';
import type { Scenario, Step } from './scenario';
import { paymentRequest } from './scenarios/paymentRequest';

const emptyFrame = {
  chain: chain({ btcTip: 1, ckbTip: 1, medianTime: 1, spvHeight: 1, infoCellAt: 1 }),
  draftChecks: null,
  orders: [],
};

const base = { chain: 'ckb', actor: 'clock', frame: emptyFrame } as const;

function scenarioOf(steps: Step[]): Scenario {
  return { ...paymentRequest, openedOn: sampleOutPoint('player-test'), steps };
}

const three = (): Scenario =>
  scenarioOf([
    { ...base, id: 'a', on: { pay: 'c' } },
    { ...base, id: 'b' },
    { ...base, id: 'c' },
  ]);

describe('ScenarioPlayer', () => {
  it('starts at the first step', () => {
    const player = new ScenarioPlayer(three());
    expect(player.index).toBe(0);
    expect(player.step.id).toBe('a');
    expect(player.length).toBe(3);
    expect(player.atStart).toBe(true);
    expect(player.atEnd).toBe(false);
  });

  it('steps forward to the end and stops there', () => {
    const player = new ScenarioPlayer(three());
    expect(player.next()).toBe(true);
    expect(player.next()).toBe(true);
    expect(player.step.id).toBe('c');
    expect(player.atEnd).toBe(true);
    expect(player.next()).toBe(false);
    expect(player.step.id).toBe('c');
  });

  it('steps back to the start and stops there', () => {
    const player = new ScenarioPlayer(three());
    player.goTo(2);
    expect(player.back()).toBe(true);
    expect(player.back()).toBe(true);
    expect(player.back()).toBe(false);
    expect(player.step.id).toBe('a');
  });

  it('jumps to a step by index and refuses indexes that are out of range or not whole', () => {
    const player = new ScenarioPlayer(three());
    expect(player.goTo(2)).toBe(true);
    expect(player.goTo(3)).toBe(false);
    expect(player.goTo(-1)).toBe(false);
    expect(player.goTo(1.5)).toBe(false);
    expect(player.goTo(2)).toBe(false);
    expect(player.index).toBe(2);
  });

  it('restarts from any step', () => {
    const player = new ScenarioPlayer(three());
    player.goTo(2);
    player.restart();
    expect(player.index).toBe(0);
  });

  it('follows the step an action leads to, which may skip ahead', () => {
    const player = new ScenarioPlayer(three());
    expect(player.can('pay')).toBe(true);
    player.perform('pay');
    expect(player.step.id).toBe('c');
  });

  it('refuses an action the current step does not offer, and stays put', () => {
    const player = new ScenarioPlayer(three());
    expect(player.can('deliver')).toBe(false);
    expect(() => player.perform('deliver')).toThrow(ScriptError);
    expect(player.index).toBe(0);
    player.next();
    expect(() => player.perform('pay')).toThrow(ScriptError);
    expect(player.index).toBe(1);
  });

  it('tells subscribers about every move and about nothing else', () => {
    const player = new ScenarioPlayer(three());
    const listener = vi.fn();
    const stop = player.subscribe(listener);

    player.next();
    player.back();
    expect(listener).toHaveBeenCalledTimes(2);

    player.back(); // already at the start: no move
    player.goTo(0); // already there: no move
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    player.next();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('rejects a scenario with no steps, a repeated step id, or an action that leads nowhere', () => {
    expect(() => new ScenarioPlayer(scenarioOf([]))).toThrow(ScriptError);
    expect(
      () =>
        new ScenarioPlayer(
          scenarioOf([
            { ...base, id: 'a' },
            { ...base, id: 'a' },
          ]),
        ),
    ).toThrow(ScriptError);
    expect(() => new ScenarioPlayer(scenarioOf([{ ...base, id: 'a', on: { pay: 'missing' } }]))).toThrow(
      ScriptError,
    );
  });
});
