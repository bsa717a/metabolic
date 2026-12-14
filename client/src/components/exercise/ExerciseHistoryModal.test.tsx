import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ScheduledExercise } from '../../types';
import { ExerciseCard } from './ExerciseCard';
import { ExerciseHistoryContent, ExerciseHistoryModal } from './ExerciseHistoryModal';

describe('ExerciseHistoryModal', () => {
  it('opens with the exercise name', () => {
    const html = renderToStaticMarkup(<ExerciseHistoryModal exerciseId="bench" name="Bench Press" onClose={() => {}} />);
    expect(html).toContain('Bench Press');
    expect(html).toContain('Loading');
  });

  it('shows the best lift and each session', () => {
    const html = renderToStaticMarkup(
      <ExerciseHistoryContent
        history={{
          best: { weight: 145, reps: 5, date: '2020-11-30' },
          sessions: [
            { date: '2020-12-07', weight: 135, reps: 8, sets: 3 },
            { date: '2020-11-30', weight: 145, reps: null, sets: 1 }
          ]
        }}
      />
    );
    expect(html).toContain('Best: 145 lb × 5 · Nov 30, 2020');
    expect(html).toContain('135 lb × 8');
    expect(html).toContain('3 sets');
    expect(html).toContain('1 set<');
    expect(html.indexOf('Dec 7, 2020')).toBeLessThan(html.lastIndexOf('Nov 30, 2020'));
  });

  it('explains an empty history', () => {
    const html = renderToStaticMarkup(<ExerciseHistoryContent history={{ best: null, sessions: [] }} />);
    expect(html).toContain('No weights logged yet. Your sets will show up here after your next workout.');
    expect(html).not.toContain('Best:');
  });
});

describe('ExerciseCard history link', () => {
  const item: ScheduledExercise = {
    id: 'a',
    exerciseId: 'bench',
    status: 'PLANNED',
    sets: 3,
    reps: '10',
    exercise: { name: 'Bench Press' }
  };
  const render = (showHistory?: boolean, patch: Partial<ScheduledExercise> = {}) =>
    renderToStaticMarkup(
      <ExerciseCard
        item={{ ...item, ...patch }}
        selectedDate="2026-12-14"
        onChange={() => {}}
        onEdit={() => {}}
        showHistory={showHistory}
      />
    );

  it('is opt-in, so a coach never sees their own weights on a client’s card', () => {
    expect(render()).not.toContain('>History<');
    expect(render(true)).toContain('>History<');
    expect(render(true, { status: 'DONE' })).toContain('>History<');
  });

  it('is left off exercises without sets', () => {
    expect(render(true, { sets: null, durationSeconds: 60 })).not.toContain('>History<');
  });
});
