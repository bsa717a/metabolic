import { describe, expect, it } from 'vitest';
import { timerCueKind, formatLiftDate, formatLiftOnDate } from './format';

describe('timerCueKind', () => {
  it('is idle above 5s and when paused', () => {
    expect(timerCueKind(5001, false)).toBe('idle');
    expect(timerCueKind(500, true)).toBe('idle');
    expect(timerCueKind(0, true)).toBe('idle');
  });

  it('is countdown from 5 seconds (amber includes silent 4)', () => {
    expect(timerCueKind(5000, false)).toBe('countdown');
    expect(timerCueKind(4000, false)).toBe('countdown');
    expect(timerCueKind(3000, false)).toBe('countdown');
    expect(timerCueKind(1, false)).toBe('countdown');
  });

  it('is go at zero', () => {
    expect(timerCueKind(0, false)).toBe('go');
    expect(timerCueKind(-10, false)).toBe('go');
  });
});

describe('lift labels', () => {
  const lift = { weight: 135, reps: 8, date: '2026-12-07' };

  it('reads weight, reps and day', () => {
    expect(formatLiftOnDate(lift, '2026-12-14')).toBe('135 lb × 8 · Dec 7');
  });

  it('drops reps that were not logged', () => {
    expect(formatLiftOnDate({ ...lift, weight: 137.5, reps: null }, '2026-12-14')).toBe('137.5 lb · Dec 7');
  });

  it('adds the year for an earlier year', () => {
    expect(formatLiftDate('2025-12-07', '2026-01-04')).toBe('Dec 7, 2025');
  });
});
