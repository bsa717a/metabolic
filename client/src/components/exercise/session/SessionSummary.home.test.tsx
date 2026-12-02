import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { POST_WORKOUT_HOME_PATH } from '../../../pages/WorkoutSessionPage';
import type { SessionSummary as SessionSummaryData } from '../../../utils/workoutSession';
import { SessionSummary } from './SessionSummary';

const SESSION_DIR = dirname(fileURLToPath(import.meta.url));

function summary(): SessionSummaryData {
  return {
    elapsedMs: 125_000,
    doneCount: 1,
    skippedCount: 0,
    totalCount: 1,
    perExercise: [
      {
        meta: {
          id: 'squat',
          name: 'Squat',
          sets: 3,
          reps: '8',
          speed: null,
          weight: 95,
          durationSeconds: null,
          distance: null
        },
        state: { setsDone: 3, outcome: 'done', actualReps: 8, actualWeight: 95 }
      }
    ]
  };
}

describe('post-workout Home navigation', () => {
  it('labels the summary button Back to Home and keeps the emerald action style', () => {
    const html = renderToStaticMarkup(<SessionSummary summary={summary()} onDone={() => {}} />);
    expect(html).toContain('Back to Home');
    expect(html).not.toContain('Back to Today');
    expect(html).toContain('bg-emerald-500');
    expect(html).toContain('rounded-2xl');
    expect(html).toContain('Workout complete');
  });

  it('sends the summary button to Home and still clears the session', () => {
    expect(POST_WORKOUT_HOME_PATH).toBe('/');
    const page = readFileSync(join(SESSION_DIR, '../../../pages/WorkoutSessionPage.tsx'), 'utf8');
    const leave = page.match(/function leaveToHome\(\) \{[\s\S]*?\n  \}/)?.[0] ?? '';
    expect(leave).toContain('clearSession(date)');
    expect(leave).toContain('navigate(POST_WORKOUT_HOME_PATH)');
    expect(leave.indexOf('clearSession(date)')).toBeLessThan(leave.indexOf('navigate(POST_WORKOUT_HOME_PATH)'));
    expect(leave).not.toContain('/exercise');
    expect(page).toContain('<SessionSummary summary={summaryData} onDone={leaveToHome} />');
    expect(page).not.toContain('leaveToToday');
    // Load failure and an empty day still return to the exercise page.
    expect(page).toContain('Back to exercise');
    expect(page.match(/Back to exercise/g)?.length).toBe(2);
  });
});
