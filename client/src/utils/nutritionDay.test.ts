import { describe, expect, it } from 'vitest';
import { todayKey } from '../services/api';
import { nextDay, nutritionDayTitle, previousDay } from './nutritionDay';

const TODAY = '2026-12-12';

describe('day navigation', () => {
  it('goes back a day at a time, across months and years', () => {
    expect(previousDay(TODAY)).toBe('2026-12-11');
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
  });

  it('goes forward up to today and no further', () => {
    expect(nextDay('2026-12-10', TODAY)).toBe('2026-12-11');
    expect(nextDay('2026-12-11', TODAY)).toBe(TODAY);
    expect(nextDay(TODAY, TODAY)).toBeNull();
    expect(nextDay('2026-12-13', TODAY)).toBeNull();
  });

  it('steps one calendar day over daylight saving changes', () => {
    expect(previousDay('2026-03-09')).toBe('2026-03-08');
    expect(previousDay('2026-03-08')).toBe('2026-03-07');
    expect(nextDay('2026-11-01', TODAY)).toBe('2026-11-02');
  });

  it('titles today and past days', () => {
    expect(nutritionDayTitle(TODAY, TODAY)).toBe("Today's Nutrition");
    expect(nutritionDayTitle('2026-12-11', TODAY)).toBe('Fri, Dec 11');
    expect(nutritionDayTitle('2025-12-31', TODAY)).toBe('Wed, Dec 31, 2025');
  });

  it('takes today from the local calendar, not UTC', () => {
    expect(todayKey(new Date(2026, 11, 11, 0, 0))).toBe('2026-12-11');
    expect(todayKey(new Date(2026, 11, 11, 23, 59))).toBe('2026-12-11');
  });
});
