export function startOfUtcDay(input = new Date()) {
  return new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
}

export function parseDateParam(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) throw new Error("Date must be YYYY-MM-DD");
  return new Date(Date.UTC(year, month - 1, day));
}

export function toDateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function localDateKey(date = new Date(), timeZone = "America/Los_Angeles") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/** Wall-clock parts (local date key + minutes since midnight) for a timezone. */
export function localTimeParts(timeZone: string, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = Number(value("hour")) % 24;
  const minute = Number(value("minute"));
  return {
    dateKey: `${value("year")}-${value("month")}-${value("day")}`,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute
  };
}

/**
 * Calendar day key (YYYY-MM-DD) to use for a user's "today". Uses the user's
 * timezone when known so meal logs, dashboards, and reminders all agree on the
 * same day; falls back to the UTC day (the app-wide default) when unset.
 */
export function userDayKey(timeZone: string | null | undefined, date = new Date()) {
  if (timeZone) return localDateKey(date, timeZone);
  return toDateKey(startOfUtcDay(date));
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseDateKeyParam(dateKey?: string | null) {
  return dateKey && DATE_KEY_RE.test(dateKey) ? dateKey : undefined;
}

export function parseClientTimeZone(value?: string | null) {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  try {
    Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return undefined;
  }
}

/** `date` and `timeZone` query params sent by the web client for local-day scoping. */
export function parseClientDayQuery(query: unknown) {
  const params = (query ?? {}) as { date?: string; timeZone?: string };
  return {
    dateKey: parseDateKeyParam(params.date),
    timeZone: parseClientTimeZone(params.timeZone)
  };
}

export function resolveRequestTimeZone(
  clientTimeZone: string | undefined,
  profileTimeZone: string | null | undefined
) {
  return clientTimeZone ?? profileTimeZone ?? null;
}

/** Furthest-ahead zone. Only used to bound "future" when we know nothing about the user's clock. */
const LATEST_TIME_ZONE = 'Pacific/Kiritimati';

/**
 * Day to log food or water on. Defaults to the user's today. Throws a 400 for a malformed date or
 * a day that has not started yet for the user.
 */
export function resolveLogDay(
  query: unknown,
  profileTimeZone: string | null | undefined,
  now = new Date()
): { dateKey: string; timeZone: string | null; isPast: boolean } {
  const { date } = (query ?? {}) as { date?: unknown };
  const timeZone = resolveRequestTimeZone(parseClientDayQuery(query).timeZone, profileTimeZone);
  const today = userDayKey(timeZone, now);
  if (date === undefined) return { dateKey: today, timeZone, isPast: false };

  if (typeof date !== 'string' || !DATE_KEY_RE.test(date) || !isCalendarDay(date)) {
    throw Object.assign(new Error('Date must be YYYY-MM-DD'), { statusCode: 400 });
  }
  if (date > (timeZone ? today : userDayKey(LATEST_TIME_ZONE, now))) {
    throw Object.assign(new Error('You can only log to today or a past day.'), { statusCode: 400 });
  }
  return { dateKey: date, timeZone, isPast: date < today };
}

/** Rejects days such as 2026-02-30, which Date.UTC would roll into March. */
function isCalendarDay(dateKey: string) {
  const day = new Date(`${dateKey}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && toDateKey(day) === dateKey;
}

export function addUtcDays(date: Date, days: number) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

/** Parse and validate an inclusive date-key range, capped at maxDays. Throws user-facing errors. */
export function parseValidatedDateRange(startDate: string, endDate: string, maxDays = 31) {
  const start = parseDateParam(startDate);
  const end = parseDateParam(endDate);
  if (start > end) throw new Error('Start date must be on or before end date.');

  const maxEnd = addUtcDays(start, maxDays);
  if (end > maxEnd) throw new Error(`Date range cannot exceed ${maxDays} days.`);

  return { start, end };
}

/** Monday = 0 … Sunday = 6 (matches client weekdayIndex). */
export function weekdayIndexFromDate(date: Date) {
  return (date.getUTCDay() + 6) % 7;
}

/** Start of the ISO week (Monday) in UTC. */
export function startOfUtcWeek(date: Date) {
  const day = startOfUtcDay(date);
  return addUtcDays(day, -weekdayIndexFromDate(day));
}
