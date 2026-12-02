import { describe, expect, it } from 'vitest';
import { justLogTodayForDate } from './justLogToday';

describe('justLogTodayForDate', () => {
  it('stays on for the calendar day it was chosen', () => {
    expect(justLogTodayForDate('2026-12-02', '2026-12-02')).toBe(true);
  });

  it('opens tomorrow on the plan again', () => {
    expect(justLogTodayForDate('2026-12-02', '2026-12-03')).toBe(false);
    expect(justLogTodayForDate(null, '2026-12-02')).toBe(false);
    expect(justLogTodayForDate('', '2026-12-02')).toBe(false);
  });
});
