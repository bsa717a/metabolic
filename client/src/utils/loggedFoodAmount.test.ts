import { describe, expect, it } from 'vitest';
import type { Meal, MealItem } from '../types';
import { withPendingActuals } from './justLogOptimistic';
import { applyLoggedFoodChanges, scaleLoggedFood, validLoggedAmount } from './loggedFoodAmount';

const item: MealItem = {
  id: 'logged', type: 'ACTUAL', nameSnapshot: 'Oats', quantity: 40, unit: 'g',
  calories: 150, protein: 5, carbs: 27, fat: 3, linkedPlannedItemId: 'planned', updatedAt: 'original'
};
const meal: Meal = {
  id: 'meal', mealNumber: 1, name: 'Breakfast', status: 'MODIFIED',
  actualCalories: 150, actualProtein: 5, actualCarbs: 27, actualFat: 3,
  plannedCalories: 150, plannedProtein: 5, plannedCarbs: 27, plannedFat: 3,
  items: [item]
};

describe('logged food amount', () => {
  it('validates amounts at the stored precision', () => {
    for (const amount of [0.01, 1.25, 23.03, 10000]) expect(validLoggedAmount(amount)).toBe(true);
    for (const amount of [0, -1, 0.001, 1.555, 10000.01, NaN, Infinity]) expect(validLoggedAmount(amount)).toBe(false);
  });

  it('scales the food and updates actual totals while preserving the plan and targets', () => {
    const replacement = scaleLoggedFood(item, 60);
    const { meal: edited, delta } = applyLoggedFoodChanges(meal, new Map([['logged', { original: item, replacement }]]));
    expect(edited.items).toEqual([{ ...item, quantity: 60, calories: 225, protein: 7.5, carbs: 40.5, fat: 4.5 }]);
    expect(edited).toMatchObject({ actualCalories: 225, actualProtein: 7.5, plannedCalories: 150 });
    const log = {
      caloriesActual: 150, proteinActual: 5, carbsActual: 27, fatActual: 3,
      calorieTarget: 2010, proteinTarget: 140, carbTarget: 205, fatTarget: 70
    };
    expect(withPendingActuals(log, delta)).toEqual({
      ...log, caloriesActual: 225, proteinActual: 7.5, carbsActual: 40.5, fatActual: 4.5
    });
  });

  it('applies a removal immediately and restores the original when the change is cleared', () => {
    const { meal: edited } = applyLoggedFoodChanges(meal, new Map([['logged', { original: item, replacement: null }]]));
    expect(edited).toMatchObject({ items: [], actualCalories: 0, actualProtein: 0 });
    expect(applyLoggedFoodChanges(meal, new Map()).meal).toBe(meal);
  });

  it('does not double-count an edit after refreshed data arrives', () => {
    const replacement = scaleLoggedFood(item, 60);
    const changes = new Map([['logged', { original: item, replacement }]]);
    const refreshed = { ...meal, actualCalories: 225, items: [{ ...replacement, updatedAt: 'saved' }] };
    expect(applyLoggedFoodChanges(refreshed, changes).meal).toBe(refreshed);
  });
});
