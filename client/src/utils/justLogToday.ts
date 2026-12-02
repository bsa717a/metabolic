import { todayKey } from '../services/api';

const STORAGE_KEY = 'metabolic.justLogToday';

/** True only when the stored value is this calendar day. A previous day falls back to the plan. */
export function justLogTodayForDate(stored: string | null, date: string) {
  return stored === date;
}

export function readJustLogToday(date = todayKey()) {
  try {
    return justLogTodayForDate(window.localStorage.getItem(STORAGE_KEY), date);
  } catch {
    return false;
  }
}

export function writeJustLogToday(enabled: boolean, date = todayKey()) {
  try {
    if (enabled) window.localStorage.setItem(STORAGE_KEY, date);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private browsing can block storage. The mode still works until reload.
  }
}
