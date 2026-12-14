import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SessionExerciseCard } from './SessionExerciseCard';
import type { LastExerciseLift } from '../../../types';
import type { SessionExerciseMeta } from '../../../utils/workoutSession';

function meta(partial: Partial<SessionExerciseMeta>): SessionExerciseMeta {
  return {
    id: 'a',
    name: 'Move',
    sets: null,
    reps: null,
    speed: null,
    weight: null,
    durationSeconds: null,
    distance: null,
    ...partial
  };
}

function render(
  partial: Partial<SessionExerciseMeta>,
  remainingMs: number | null = null,
  lastLift: LastExerciseLift | null = null
) {
  return renderToStaticMarkup(
    <SessionExerciseCard
      meta={meta(partial)}
      currentSet={1}
      per={{ setsDone: 0 }}
      lastLift={lastLift}
      durationRemainingMs={remainingMs}
      paused={false}
      onCompleteSet={() => {}}
      onAdjust={() => {}}
      onSkip={() => {}}
      onShowHistory={() => {}}
      onPause={() => {}}
      onResume={() => {}}
    />
  );
}

describe('SessionExerciseCard prescriptions', () => {
  it('shows the rep stepper for a rep-only set', () => {
    const html = render({ name: 'Bench', sets: 3, reps: '10' });
    expect(html).toContain('Set 1 of 3');
    expect(html).toContain('aria-label="Decrease Reps"');
    expect(html).toContain('Complete set');
    expect(html).not.toContain('>Pause<');
  });

  it('keeps a single countdown and no rep stepper when there are no sets', () => {
    const html = render({ name: 'Run', durationSeconds: 45 }, 45_000);
    expect(html).toContain('45s');
    expect(html).toContain('>Pause<');
    expect(html).toContain('Actual duration');
    expect(html).toContain('>Done<');
    expect(html).not.toContain('aria-label="Decrease Reps"');
  });

  it('reads STOP at the end of a work countdown', () => {
    const html = render({ name: 'Plank', sets: 3, durationSeconds: 30 }, 0);
    expect(html).toContain('STOP');
    expect(html).not.toContain('>GO<');
    expect(html).not.toContain('>Time<');
  });

  it('times each set without a rep stepper when only duration is set', () => {
    const html = render({ name: 'Plank', sets: 3, durationSeconds: 30 }, 30_000);
    expect(html).toContain('Set 1 of 3');
    expect(html).toContain('30s');
    expect(html).toContain('>Pause<');
    expect(html).toContain('>Done<');
    expect(html).not.toContain('aria-label="Decrease Reps"');
    expect(html).not.toContain('Actual duration');
  });

  it('shows the rep stepper and the countdown when both are set', () => {
    const html = render({ name: 'Push-up', sets: 3, reps: '15/12/10', durationSeconds: 30 }, 30_000);
    expect(html).toContain('30s');
    expect(html).toContain('aria-label="Decrease Reps"');
    expect(html).toContain('>Pause<');
    expect(html).toContain('>Done<');
  });

  it('keeps the primary action off the grip edges without shrinking its height', () => {
    const html = render({ name: 'Bench', sets: 3, reps: '10' });
    const complete = html.match(/<button[^>]*>Complete set<\/button>/)?.[0] ?? '';
    expect(complete).toContain('w-[75%]');
    expect(complete).toContain('max-w-[75%]');
    expect(complete).toContain('mx-auto');
    expect(complete).toContain('min-h-[12rem]');
    expect(complete).toContain('py-8');
    expect(complete).not.toContain('w-full');
  });
});

describe('SessionExerciseCard last weight', () => {
  const last = { exerciseId: 'bench', date: '2020-12-07', weight: 145, reps: 8, sets: 3 };
  const weightStepper = (html: string) => html.slice(html.indexOf('Decrease Weight'));

  it('shows last time and starts the stepper from it', () => {
    const html = render({ name: 'Bench', sets: 3, reps: '10', weight: 135 }, null, last);
    expect(html).toContain('Last: 145 lb × 8 · Dec 7, 2020');
    expect(weightStepper(html)).toContain('>145<');
  });

  it('falls back to the plan without a last weight', () => {
    const html = render({ name: 'Bench', sets: 3, reps: '10', weight: 135 });
    expect(html).not.toContain('Last:');
    expect(html).toMatch(/<button[^>]*min-h-11[^>]*>History<\/button>/);
    expect(weightStepper(html)).toContain('>135<');
  });

  it('stays out of exercises without a weight stepper', () => {
    const html = render({ name: 'Run', durationSeconds: 45 }, 45_000, last);
    expect(html).not.toContain('Last:');
    expect(html).not.toContain('>History<');
  });
});

describe('SessionExerciseCard media', () => {
  it('shows a thumbnail with a play icon when there is a video', () => {
    const html = render({ name: 'Bench', imageUrl: 'https://media.test/a.jpg', howToVideoUrl: 'https://media.test/a.mp4' });
    expect(html).toContain('aria-label="Watch how to do Bench"');
    expect(html).toContain('src="https://media.test/a.jpg"');
    expect(html).toContain('h-[84px] w-[84px]');
    expect(html).toContain('exercise-media-play');
  });

  it('shows a GIF without a play icon', () => {
    const html = render({ name: 'Bench', imageUrl: 'https://media.test/a.gif' });
    expect(html).toContain('aria-label="View demo of Bench"');
    expect(html).toContain('<img src="https://media.test/a.gif"');
    expect(html).not.toContain('exercise-media-play');
  });

  it('shows nothing without media', () => {
    const html = render({ name: 'Bench' });
    expect(html).not.toContain('exercise-media');
    expect(html).not.toContain('h-[84px]');
  });
});
