import { describe, expect, it } from 'vitest';
import { BUYER_CHECK_IDS } from '../sample/fixtures';
import { copy, type RuleText } from './index';

function isRuleText(value: unknown): value is RuleText {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.keys(value).sort().join() === 'ref,text' &&
    typeof (value as RuleText).text === 'string'
  );
}

/** Every rule sentence reachable without calling a function. */
function collect(value: unknown, path: string, out: [string, RuleText][]): void {
  if (isRuleText(value)) {
    out.push([path, value]);
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      collect(child, `${path}.${key}`, out);
    }
  }
}

const subjects = ['spore', 'paymentRequest'] as const;

describe('copy', () => {
  it('gives every rule sentence a reference into the design doc', () => {
    const found: [string, RuleText][] = [];
    collect(copy, 'copy', found);
    for (const checks of [copy.seller.checks, copy.buyer.checks]) {
      for (const [id, entry] of Object.entries(checks)) {
        for (const subject of subjects) {
          found.push([`${id}/${subject}`, entry.rule(subject)]);
        }
      }
    }
    expect(found.length).toBeGreaterThan(40);
    for (const [path, entry] of found) {
      expect(entry.text.trim(), path).not.toBe('');
      // A section (§2.4), a rule (取-1, 交-7, 检-10, 卖-3) or a case (D-72).
      expect(entry.ref, path).toMatch(/§\d|[取交检卖]-\d|D-\d/);
    }
  });

  it('has text for each of the 15 checks before paying and the 7 before locking', () => {
    expect(Object.keys(copy.buyer.checks).sort()).toEqual([...BUYER_CHECK_IDS].sort());
    expect(Object.keys(copy.buyer.checks)).toHaveLength(15);
    expect(Object.keys(copy.seller.checks)).toHaveLength(7);
    for (const [id, entry] of Object.entries(copy.buyer.checks)) {
      expect(entry.label, id).toBe(`检-${id.replace('check-', '')}`);
    }
    for (const [id, entry] of Object.entries(copy.seller.checks)) {
      expect(entry.label, id).toBe(`卖-${id.replace('seller-', '')}`);
    }
  });

  it('words the four replaced checks differently for a payment request (design §2.7)', () => {
    for (const id of ['check-3', 'check-5', 'check-6', 'check-12']) {
      const entry = copy.buyer.checks[id];
      expect(entry?.rule('paymentRequest').text, id).not.toBe(entry?.rule('spore').text);
      expect(entry?.rule('paymentRequest').ref, id).toContain('§2.7');
    }
  });
});
