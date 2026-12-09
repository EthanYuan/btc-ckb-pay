import type { ActionKind, Frame, Scenario, Step } from './scenario';

/** Thrown when the script is asked for something the current step does not offer. */
export class ScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScriptError';
  }
}

/**
 * Plays one scenario step by step.
 *
 * "Next" follows the steps in order. An action started on the page
 * (`perform`) follows the step's `on` table instead, which may skip ahead.
 */
export class ScenarioPlayer {
  readonly scenario: Scenario;
  private position = 0;
  private readonly listeners = new Set<() => void>();

  constructor(scenario: Scenario) {
    this.scenario = scenario;
    const ids = scenario.steps.map((step) => step.id);
    if (ids.length === 0) {
      throw new ScriptError(`scenario "${scenario.id}" has no steps`);
    }
    if (new Set(ids).size !== ids.length) {
      throw new ScriptError(`scenario "${scenario.id}" repeats a step id`);
    }
    for (const step of scenario.steps) {
      for (const target of Object.values(step.on ?? {})) {
        if (!ids.includes(target)) {
          throw new ScriptError(`step "${step.id}" leads to unknown step "${target}"`);
        }
      }
    }
  }

  get index(): number {
    return this.position;
  }

  get length(): number {
    return this.scenario.steps.length;
  }

  get step(): Step {
    // The constructor rejects empty scenarios and `position` stays in range.
    return this.scenario.steps[this.position] as Step;
  }

  get frame(): Frame {
    return this.step.frame;
  }

  get atStart(): boolean {
    return this.position === 0;
  }

  get atEnd(): boolean {
    return this.position === this.length - 1;
  }

  /** Moves to the following step. Returns false at the end. */
  next(): boolean {
    return this.goTo(this.position + 1);
  }

  /** Moves to the preceding step. Returns false at the start. */
  back(): boolean {
    return this.goTo(this.position - 1);
  }

  /** Jumps to a step by index. Returns false when the index is out of range or already current. */
  goTo(index: number): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= this.length || index === this.position) {
      return false;
    }
    this.position = index;
    this.notify();
    return true;
  }

  restart(): void {
    this.goTo(0);
  }

  /** Whether the current step offers this action. */
  can(action: ActionKind): boolean {
    return this.step.on?.[action] !== undefined;
  }

  /** Starts an action offered by the current step and moves to the step it leads to. */
  perform(action: ActionKind): void {
    const target = this.step.on?.[action];
    if (target === undefined) {
      throw new ScriptError(`step "${this.step.id}" of the script does not offer "${action}"`);
    }
    this.goTo(this.scenario.steps.findIndex((step) => step.id === target));
  }

  /** Calls `listener` after every move. Returns a function that removes it. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
