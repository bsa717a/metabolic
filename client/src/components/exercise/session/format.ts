import { parseDateKey, todayKey } from '../../../services/api';

export type TimerCueKind = 'idle' | 'countdown' | 'go';

/** Visual/audio cue band for a running rest or duration timer. */
export function timerCueKind(remainingMs: number, paused: boolean): TimerCueKind {
  if (paused) return 'idle';
  if (remainingMs <= 0) return 'go';
  if (remainingMs <= 5000) return 'countdown';
  return 'idle';
}

/** Format milliseconds as m:ss (or h:mm:ss past an hour). */
export function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** "135 lb × 8", or "135 lb" when reps were not logged. */
export function formatLift({ weight, reps }: { weight: number; reps: number | null }): string {
  return reps ? `${weight} lb × ${reps}` : `${weight} lb`;
}

/** "Dec 7", with the year once it is not this year. */
export function formatLiftDate(date: string, today = todayKey()): string {
  return parseDateKey(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
    timeZone: 'UTC'
  });
}

/** "135 lb × 8 · Dec 7" */
export function formatLiftOnDate(
  lift: { weight: number; reps: number | null; date: string },
  today?: string
): string {
  return `${formatLift(lift)} · ${formatLiftDate(lift.date, today)}`;
}
