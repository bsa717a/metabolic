import { describe, expect, it } from 'vitest';
import type { ExerciseRoutineDayExtra, ExerciseTemplateItem } from '../types';
import {
  dragTargetIndex,
  moveExerciseKey,
  routineWeekdayIsRest,
  visibleRoutineDayExercises
} from './routineDayEdits';

function templateItem(id: string, name: string, sets = 3, reps = '10'): ExerciseTemplateItem {
  return {
    id,
    exerciseId: id,
    sortOrder: 0,
    sets,
    reps,
    speed: '1/2',
    durationSeconds: null,
    distance: null,
    weight: null,
    exercise: { name }
  };
}

function extra(id: string, name: string): ExerciseRoutineDayExtra {
  return {
    id,
    exerciseId: id,
    sortOrder: 0,
    sets: 4,
    reps: '8',
    speed: null,
    durationSeconds: null,
    distance: null,
    weight: null,
    exercise: { id, name }
  };
}

describe('visibleRoutineDayExercises', () => {
  it('drops a removed plan exercise and keeps an added one with its usual prescription', () => {
    const visible = visibleRoutineDayExercises({
      templateItems: [templateItem('push', 'Push-up'), templateItem('squat', 'Goblet squat', 5, '12')],
      excludedTemplateItemIds: ['squat'],
      itemOverrides: [{ templateItemId: 'push', sets: 2, reps: '15/12/10' }],
      extras: [extra('plank', 'Plank')]
    });

    expect(visible.map((item) => item.name)).toEqual(['Push-up', 'Plank']);
    expect(visible[0]).toMatchObject({ source: 'template', sets: 2, reps: '15/12/10' });
    expect(visible[1]).toMatchObject({ source: 'extra', sets: 4, reps: '8', extraId: 'plank' });
  });
});

describe('visibleRoutineDayExercises with a saved order', () => {
  const day = {
    templateItems: [templateItem('push', 'Push-up'), templateItem('squat', 'Squat'), templateItem('row', 'Row')],
    extras: [extra('plank', 'Plank')]
  };
  const keys = (exerciseOrder: string[] | null | undefined, excludedTemplateItemIds: string[] = []) =>
    visibleRoutineDayExercises({ ...day, excludedTemplateItemIds, exerciseOrder }).map((item) => item.key);
  const defaultKeys = ['template:push', 'template:squat', 'template:row', 'extra:plank'];

  it('keeps plan order then added exercises when nothing is saved', () => {
    expect(keys(null)).toEqual(defaultKeys);
    expect(keys(undefined)).toEqual(defaultKeys);
    expect(keys([])).toEqual(defaultKeys);
  });

  it('mixes plan and added exercises in the saved order', () => {
    const saved = ['extra:plank', 'template:row', 'template:push', 'template:squat'];
    expect(keys(saved)).toEqual(saved);
  });

  it('puts exercises missing from the saved order last', () => {
    expect(keys(['template:row', 'template:push'])).toEqual([
      'template:row',
      'template:push',
      'template:squat',
      'extra:plank'
    ]);
  });

  it('ignores saved keys that are gone, removed from the day, or repeated', () => {
    expect(
      keys(['extra:gone', 'template:squat', 'template:row', 'template:row', 'extra:plank', 'template:push'], ['squat'])
    ).toEqual(['template:row', 'extra:plank', 'template:push']);
  });
});

describe('moveExerciseKey', () => {
  it('moves a key and stops at the ends', () => {
    expect(moveExerciseKey(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
    expect(moveExerciseKey(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b']);
    expect(moveExerciseKey(['a', 'b', 'c'], 'b', 9)).toEqual(['a', 'c', 'b']);
  });

  it('returns the same list when nothing moves', () => {
    const list = ['a', 'b'];
    expect(moveExerciseKey(list, 'a', -1)).toBe(list);
    expect(moveExerciseKey(list, 'missing', 1)).toBe(list);
  });
});

describe('dragTargetIndex', () => {
  const others = [
    { top: 0, bottom: 100 },
    { top: 110, bottom: 150 }
  ];

  it('uses row middles, so a gap between rows does not send the row to the end', () => {
    expect(dragTargetIndex(-20, others)).toBe(0);
    expect(dragTargetIndex(49, others)).toBe(0);
    expect(dragTargetIndex(105, others)).toBe(1);
    expect(dragTargetIndex(400, others)).toBe(2);
  });
});

describe('routineWeekdayIsRest', () => {
  it('is rest only when the weekday has no plan workout and no added exercises', () => {
    expect(routineWeekdayIsRest({ templateId: null, extras: [] })).toBe(true);
    expect(routineWeekdayIsRest({ templateId: 'push', extras: [] })).toBe(false);
    expect(routineWeekdayIsRest({ templateId: null, extras: [extra('walk', 'Walk')] })).toBe(false);
  });
});
