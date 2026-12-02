import { describe, expect, it } from 'vitest';
import { chooseJustLogMeal, type JustLogMealRef } from './justLogMeal';

function meal(overrides: Partial<JustLogMealRef> & Pick<JustLogMealRef, 'id' | 'name' | 'mealNumber'>): JustLogMealRef {
  return { items: [], ...overrides };
}

const breakfast = meal({
  id: 'breakfast',
  name: 'Breakfast',
  mealNumber: 1,
  items: [{ type: 'PLANNED' }]
});

describe('chooseJustLogMeal', () => {
  it('does not log onto the first planned meal', () => {
    const choice = chooseJustLogMeal([
      breakfast,
      meal({ id: 'lunch', name: 'Lunch', mealNumber: 2, items: [{ type: 'PLANNED' }, { type: 'ACTUAL' }] })
    ]);
    expect(choice).toEqual({ action: 'create', name: 'Logged today', mealNumber: 3 });
  });

  it('reuses a Logged today meal that has no planned items', () => {
    const choice = chooseJustLogMeal([
      breakfast,
      meal({
        id: 'logged',
        name: '  logged TODAY  ',
        mealNumber: 6,
        items: [{ type: 'ACTUAL' }]
      })
    ]);
    expect(choice).toEqual({ action: 'reuse', mealId: 'logged' });
  });

  it('skips a Logged today meal that still has planned items and appends past the highest number', () => {
    const choice = chooseJustLogMeal([
      meal({
        id: 'named-plan',
        name: 'Logged today',
        mealNumber: 4,
        items: [{ type: 'PLANNED' }]
      }),
      meal({ id: 'snack', name: 'Snack', mealNumber: 7, items: [] })
    ]);
    expect(choice).toEqual({ action: 'create', name: 'Logged today', mealNumber: 8 });
  });

  it('starts at meal 1 when the day has no meals', () => {
    expect(chooseJustLogMeal([])).toEqual({ action: 'create', name: 'Logged today', mealNumber: 1 });
  });

  it('never reuses a meal that has planned items', () => {
    const meals = [
      breakfast,
      meal({ id: 'same-name', name: 'Logged today', mealNumber: 3, items: [{ type: 'PLANNED' }] }),
      meal({ id: 'open', name: 'Logged today', mealNumber: 8, items: [{ type: 'ACTUAL' }] })
    ];
    const choice = chooseJustLogMeal(meals);
    expect(choice.action).toBe('reuse');
    if (choice.action !== 'reuse') return;
    const target = meals.find((item) => item.id === choice.mealId);
    expect(target?.items?.some((item) => item.type === 'PLANNED')).toBe(false);
    expect(choice.mealId).toBe('open');
  });
});
