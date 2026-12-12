import { addDays, parseDateKey } from '../services/api';

/** Days are device-local YYYY-MM-DD keys. `today` is passed in so the card follows midnight. */

export function previousDay(day: string) {
  return addDays(day, -1);
}

/** Null on today: food cannot be logged to a day that has not started. */
export function nextDay(day: string, today: string) {
  return day < today ? addDays(day, 1) : null;
}

/** "Fri, Dec 11", with the year once it is not this year's. */
export function formatDay(day: string, today: string) {
  return parseDateKey(day).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
    timeZone: 'UTC'
  });
}

export function nutritionDayTitle(day: string, today: string) {
  return day === today ? "Today's Nutrition" : formatDay(day, today);
}
