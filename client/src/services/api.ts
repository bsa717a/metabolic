import { forceTokenRefresh, getIdToken } from './auth';
import { recordFailedRequest } from './diagnostics';
import { nativeAwareFetch } from './nativeHttp';
import { assertAiConsentForPath } from './aiConsent';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080';

function isAuthError(status: number): boolean {
  return status === 401;
}

export type EntitlementErrorPayload = {
  error: string;
  feature: string;
  requiredPlan: string;
  currentPlan: string;
  upgradePlan: string;
};

export class EntitlementError extends Error {
  payload: EntitlementErrorPayload;

  constructor(payload: EntitlementErrorPayload) {
    super(payload.error);
    this.name = 'EntitlementError';
    this.payload = payload;
  }
}

async function executeRequest(
  path: string,
  method: string,
  body: BodyInit | undefined,
  token: string | null,
  options: RequestInit
): Promise<Response> {
  return nativeAwareFetch(`${API_URL}${path}`, {
    ...options,
    method,
    body,
    signal: options.signal ?? AbortSignal.timeout(15_000),
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    }
  });
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  assertAiConsentForPath(path);
  const method = (options.method ?? 'GET').toUpperCase();
  const body = options.body ?? (['POST', 'PUT', 'PATCH'].includes(method) ? '{}' : undefined);

  let token = await getIdToken();
  let response: Response;
  let retried = false;

  try {
    response = await executeRequest(path, method, body, token, options);

    if (isAuthError(response.status) && token && !retried) {
      retried = true;
      const freshToken = await forceTokenRefresh();
      if (freshToken && freshToken !== token) {
        token = freshToken;
        response = await executeRequest(path, method, body, token, options);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network request failed';
    if (message === 'Load failed' || message === 'Failed to fetch') {
      throw new Error('Could not reach the server. Make sure the API is running.');
    }
    throw new Error(message);
  }

  if (!response.ok) {
    recordFailedRequest(method, path, response.status);
    const payload = await response.json().catch(() => null);
    if (response.status === 402 && payload?.requiredPlan) {
      throw new EntitlementError(payload as EntitlementErrorPayload);
    }
    throw new Error(payload?.error ?? payload?.message ?? response.statusText);
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

async function executeBlobRequest(path: string, token: string | null): Promise<Response> {
  return nativeAwareFetch(
    `${API_URL}${path}`,
    {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    },
    { responseType: 'blob' }
  );
}

/** Authenticated binary fetch (e.g. proxied progress photos for MediaPipe). */
export async function apiBlob(path: string): Promise<Blob> {
  let token = await getIdToken();
  let response: Response;
  let retried = false;

  try {
    response = await executeBlobRequest(path, token);

    if (isAuthError(response.status) && token && !retried) {
      retried = true;
      const freshToken = await forceTokenRefresh();
      if (freshToken && freshToken !== token) {
        token = freshToken;
        response = await executeBlobRequest(path, token);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network request failed';
    if (message === 'Load failed' || message === 'Failed to fetch') {
      throw new Error('Could not reach the server. Make sure the API is running.');
    }
    throw new Error(message);
  }
  if (!response.ok) {
    recordFailedRequest('GET', path, response.status);
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error ?? payload?.message ?? response.statusText);
  }
  return response.blob();
}

export function todayKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Query params for endpoints that scope data to the user's local calendar day. */
export function clientTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return '';
  }
}

export function todayDateParam() {
  return dayDateParam(todayKey());
}

export function dayDateParam(date: string) {
  const params = new URLSearchParams({ date });
  const timeZone = clientTimeZone();
  if (timeZone) params.set('timeZone', timeZone);
  return params.toString();
}

export function parseDateKey(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

export function toDateKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number) {
  const d = parseDateKey(date);
  d.setUTCDate(d.getUTCDate() + days);
  return toDateKey(d);
}

export function tomorrowKey(date = new Date()) {
  return addDays(todayKey(date), 1);
}

/**
 * Calendar day (YYYY-MM-DD) for a person in their timezone.
 * Matches the server `userDayKey`: profile timezone when set, otherwise the UTC day.
 */
export function dateKeyInTimeZone(timeZone: string | null | undefined, date = new Date()) {
  const trimmed = timeZone?.trim();
  if (trimmed) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: trimmed,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(date);
      const value = (type: string) => parts.find((part) => part.type === type)?.value;
      const year = value('year');
      const month = value('month');
      const day = value('day');
      if (year && month && day) return `${year}-${month}-${day}`;
    } catch {
      // Invalid zone falls through to the UTC day.
    }
  }
  return toDateKey(date);
}

/**
 * Day the coach nutrition editor opens on: the day after the client's today.
 * Editing the client's current day partway through rewrites the meals still ahead of them.
 */
export function coachNutritionStartDate(timeZone: string | null | undefined, date = new Date()) {
  return addDays(dateKeyInTimeZone(timeZone, date), 1);
}

export function startOfWeek(date: string) {
  const d = parseDateKey(date);
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return toDateKey(d);
}

export function getWeekDates(weekStart: string) {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function isToday(date: string) {
  return date === todayKey();
}

export function isFuture(date: string) {
  return date > todayKey();
}

export function formatWeekRange(weekStart: string) {
  const end = addDays(weekStart, 6);
  const start = parseDateKey(weekStart);
  const endDate = parseDateKey(end);
  const opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', timeZone: 'UTC' };
  const startStr = start.toLocaleDateString('en-US', opts);
  const endStr = endDate.toLocaleDateString('en-US', opts);
  if (start.getUTCMonth() === endDate.getUTCMonth()) {
    return `${start.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })} ${start.getUTCDate()} – ${endDate.getUTCDate()}`;
  }
  return `${startStr} – ${endStr}`;
}

export function formatDayAbbrev(date: string) {
  return parseDateKey(date).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
}

export function formatDayNumber(date: string) {
  return parseDateKey(date).getUTCDate();
}

/** Client nutrition day label, e.g. "Thu 8". */
export function formatDayLabel(date: string) {
  return `${formatDayAbbrev(date)} ${formatDayNumber(date)}`;
}

/**
 * Day-totals subtitle. Hidden on that person's today; otherwise the client-style
 * label, never a raw YYYY-MM-DD.
 */
export function dayTotalsDateLabel(selectedDate: string, todayDate: string) {
  if (selectedDate === todayDate) return null;
  return formatDayLabel(selectedDate);
}

export function startOfMonth(date: string) {
  const d = parseDateKey(date);
  return toDateKey(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)));
}

export function endOfMonth(date: string) {
  const d = parseDateKey(date);
  return toDateKey(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)));
}

export function addMonths(date: string, months: number) {
  const d = parseDateKey(date);
  return toDateKey(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, d.getUTCDate())));
}

export function formatMonthLabel(date: string) {
  return parseDateKey(date).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function getMonthGridDates(monthStart: string) {
  const firstDay = parseDateKey(monthStart);
  const gridStart = parseDateKey(startOfWeek(monthStart));
  const month = firstDay.getUTCMonth();
  const dates: string[] = [];
  for (let i = 0; i < 42; i += 1) {
    dates.push(addDays(toDateKey(gridStart), i));
  }
  return { dates, month };
}
