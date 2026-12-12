import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chooseMealForSlot } from './logMealSlot.js';

function meal(mealNumber: number, name: string, items: string[] = [], status = 'PLANNED') {
  return { id: `${name}-${mealNumber}`, mealNumber, name, status, items: items.map((type) => ({ type })) };
}

function reusedId(choice: ReturnType<typeof chooseMealForSlot<ReturnType<typeof meal>>>) {
  return choice.action === 'reuse' ? choice.meal.id : null;
}

describe('chooseMealForSlot', () => {
  const coachDay = [
    meal(1, 'Breakfast', ['PLANNED']),
    meal(2, 'Morning Snack', ['PLANNED']),
    meal(3, 'Lunch', ['PLANNED']),
    meal(4, 'Snack 2', ['PLANNED']),
    meal(5, 'Dinner', ['PLANNED']),
    meal(6, 'Evening Snack', ['PLANNED'])
  ];

  it("reuses the coach plan's meal of that name without changing it", () => {
    const before = structuredClone(coachDay);
    assert.equal(reusedId(chooseMealForSlot(coachDay, 'BREAKFAST')), 'Breakfast-1');
    assert.equal(reusedId(chooseMealForSlot(coachDay, 'LUNCH')), 'Lunch-3');
    assert.equal(reusedId(chooseMealForSlot(coachDay, 'DINNER')), 'Dinner-5');
    assert.equal(reusedId(chooseMealForSlot(coachDay, 'SNACK')), 'Morning Snack-2');
    assert.deepEqual(coachDay, before);
  });

  it('creates a meal after the last one when none matches', () => {
    const meals = [meal(1, 'Logged today', ['ACTUAL'], 'MODIFIED'), meal(4, 'Meal 4', ['PLANNED'])];
    assert.deepEqual(chooseMealForSlot(meals, 'DINNER'), {
      action: 'create', mealNumber: 5, name: 'Dinner', plannedTime: '18:30'
    });
    assert.deepEqual(chooseMealForSlot([], 'SNACK'), {
      action: 'create', mealNumber: 1, name: 'Snack', plannedTime: '15:30'
    });
  });

  it('prefers the meal already being logged to, then an unplanned one', () => {
    const planned = meal(2, 'Snack', ['PLANNED']);
    const empty = meal(4, 'Snack');
    const logged = meal(6, 'Snack', ['PLANNED', 'ACTUAL'], 'MODIFIED');
    assert.equal(reusedId(chooseMealForSlot([planned, empty, logged], 'SNACK')), 'Snack-6');
    assert.equal(reusedId(chooseMealForSlot([planned, empty], 'SNACK')), 'Snack-4');
  });

  it('leaves a meal eaten as planned alone while another one fits', () => {
    const done = meal(2, 'Snack', ['PLANNED', 'ACTUAL'], 'EATEN_AS_PLANNED');
    assert.equal(reusedId(chooseMealForSlot([done, meal(4, 'Snack', ['PLANNED'])], 'SNACK')), 'Snack-4');
    assert.equal(reusedId(chooseMealForSlot([done], 'SNACK')), 'Snack-2');
  });

  it('keeps snacks named after a meal out of that meal', () => {
    const meals = [meal(1, 'Breakfast snack'), meal(2, 'Pre-dinner snack')];
    assert.equal(chooseMealForSlot(meals, 'BREAKFAST').action, 'create');
    assert.equal(chooseMealForSlot(meals, 'DINNER').action, 'create');
  });
});
