import { copy } from '../copy';
import type { OutPoint, UnixSeconds } from '../pay';

const dateTime = new Intl.DateTimeFormat(copy.locale, {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const number = new Intl.NumberFormat(copy.locale);

/** A moment, always in UTC so that the sample reads the same everywhere. */
export function formatTime(time: UnixSeconds): string {
  return `${dateTime.format(new Date(time * 1000))} ${copy.timeZoneLabel}`;
}

export function formatNumber(value: number): string {
  return number.format(value);
}

export function formatSats(sats: number): string {
  return copy.units.sats(formatNumber(sats));
}

export function formatCkb(shannons: number): string {
  return copy.units.ckb(String(shannons / 100_000_000));
}

/** A length of time, in its two largest units: "2 d 23 h", "56 min 5 s". */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const units: [number, string][] = [
    [Math.floor(total / 86_400), copy.units.day],
    [Math.floor((total % 86_400) / 3600), copy.units.hour],
    [Math.floor((total % 3600) / 60), copy.units.minute],
    [total % 60, copy.units.second],
  ];
  const first = units.findIndex(([value]) => value > 0);
  if (first === -1) {
    return `0 ${copy.units.second}`;
  }
  return units
    .slice(first, first + 2)
    .filter(([value]) => value > 0)
    .map(([value, unit]) => `${value} ${unit}`)
    .join(' ');
}

/** The start and end of a long value, for display. The full value goes in a tooltip. */
export function shorten(value: string, head = 10, tail = 8): string {
  return value.length <= head + tail + 1 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatOutPoint(outPoint: OutPoint): string {
  return `${shorten(outPoint.txHash)}:${outPoint.index}`;
}
