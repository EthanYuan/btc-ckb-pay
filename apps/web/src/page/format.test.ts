import { describe, expect, it } from 'vitest';
import { formatCkb, formatDuration, formatSats, formatTime, shorten } from './format';

describe('formatDuration', () => {
  it('shows the two largest units', () => {
    expect(formatDuration(3 * 86_400)).toBe('3 d');
    expect(formatDuration(2 * 86_400 + 23 * 3600 + 59 * 60)).toBe('2 d 23 h');
    expect(formatDuration(3600)).toBe('1 h');
    expect(formatDuration(56 * 60 + 5)).toBe('56 min 5 s');
    expect(formatDuration(45)).toBe('45 s');
  });

  it('never goes below zero', () => {
    expect(formatDuration(0)).toBe('0 s');
    expect(formatDuration(-30)).toBe('0 s');
  });
});

describe('other formats', () => {
  it('writes times in UTC', () => {
    expect(formatTime(Date.UTC(2026, 11, 1, 19, 20, 5) / 1000)).toBe('Dec 1, 19:20:05 UTC');
  });

  it('groups digits in amounts', () => {
    expect(formatSats(200_000)).toBe('200,000 sats');
    expect(formatCkb(1_000_000)).toBe('0.01 CKB');
  });

  it('shortens long values and leaves short ones alone', () => {
    expect(shorten('0x0123456789abcdef0123456789abcdef')).toBe('0x01234567…89abcdef');
    expect(shorten('0x1234')).toBe('0x1234');
  });
});
