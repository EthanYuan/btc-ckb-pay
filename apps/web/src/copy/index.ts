import { en } from './en';

export type { RuleText } from './en';

/** The shape every language has to fill in. */
export type Copy = typeof en;

/** The text in use. Another language is added by writing a file with the same shape as `en`. */
export const copy: Copy = en;
