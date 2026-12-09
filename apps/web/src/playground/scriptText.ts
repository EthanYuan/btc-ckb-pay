import { copy } from '../copy';
import type { ScenarioId } from '../sample/scenario';

export interface StepText {
  title: string;
  text: string;
}

/** Title and summary of a scenario. */
export function scenarioText(id: ScenarioId): { title: string; summary: string } {
  const { title, summary } = copy.scenarios[id];
  return { title, summary };
}

/** Title and narration of one step, or `undefined` when the text is missing. */
export function stepText(id: ScenarioId, stepId: string): StepText | undefined {
  const steps: Record<string, StepText | undefined> = copy.scenarios[id].steps;
  return steps[stepId];
}
