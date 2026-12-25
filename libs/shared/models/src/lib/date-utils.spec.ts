import { describe, expect, it } from 'vitest';
import {
  berlinDay,
  nextBerlinMidnight,
  addMonths,
  calendarDays,
  toLocalIsoDate,
} from './date-utils';

describe('date utilities', () => {
  it('wechselt korrekt zwischen Monaten', () => {
    expect(toLocalIsoDate(addMonths(new Date(2026, 0, 1), 1))).toBe(
      '2026-02-01',
    );
    expect(toLocalIsoDate(addMonths(new Date(2026, 0, 1), -1))).toBe(
      '2025-12-01',
    );
  });

  it('erzeugt sechs vollständige Kalenderwochen ab Montag', () => {
    const days = calendarDays(new Date(2026, 8, 1), new Date(2026, 8, 20));
    expect(days).toHaveLength(42);
    expect(days[0].date).toBe('2026-08-31');
    expect(days.find((day) => day.date === '2026-09-20')?.isToday).toBe(true);
  });
});

it.each([
  ['2026-03-28', '2026-03-28T23:00Z'],
  ['2026-03-29', '2026-03-29T22:00Z'],
  ['2026-10-24', '2026-10-24T22:00Z'],
  ['2026-10-25', '2026-10-25T23:00Z'],
])('sperrt den %s genau um Berliner Mitternacht', (day, utc) => {
  const midnight = nextBerlinMidnight(day);
  expect(midnight).toBe(Date.parse(utc));
  expect(berlinDay(new Date(midnight - 1))).toBe(day);
  expect(berlinDay(new Date(midnight))).not.toBe(day);
});
