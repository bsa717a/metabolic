import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dedupeRecentlyEaten, recentlyEatenKey, recentlyEatenSince, type RecentlyEatenRow } from './recentlyEatenService.js';

function row(overrides: Partial<RecentlyEatenRow> & Pick<RecentlyEatenRow, 'id' | 'nameSnapshot' | 'createdAt'>): RecentlyEatenRow {
  return {
    foodId: null,
    quantity: 1,
    unit: 'serving',
    calories: 100,
    protein: 10,
    carbs: 5,
    fat: 2,
    ...overrides
  };
}

describe('recentlyEatenSince', () => {
  it('covers 30 calendar days including today', () => {
    const today = new Date(Date.UTC(2026, 11, 2));
    assert.equal(recentlyEatenSince(today).toISOString().slice(0, 10), '2026-11-03');
  });
});

describe('dedupeRecentlyEaten', () => {
  it('keeps the latest portion for a repeated food and orders newest first', () => {
    const foods = dedupeRecentlyEaten([
      row({
        id: 'old',
        foodId: 'yogurt',
        nameSnapshot: 'Greek yogurt',
        quantity: 1,
        unit: 'cup',
        calories: 120,
        createdAt: new Date('2026-11-01T12:00:00Z')
      }),
      row({
        id: 'eggs',
        foodId: null,
        nameSnapshot: 'Eggs',
        quantity: 2,
        unit: 'egg',
        calories: 140,
        createdAt: new Date('2026-11-20T12:00:00Z')
      }),
      row({
        id: 'new',
        foodId: 'yogurt',
        nameSnapshot: 'Greek yogurt',
        quantity: 1.5,
        unit: 'cup',
        calories: 180,
        createdAt: new Date('2026-12-01T12:00:00Z')
      })
    ]);

    assert.deepEqual(
      foods.map((food) => ({ id: food.id, quantity: food.quantity, calories: food.calories })),
      [
        { id: 'new', quantity: 1.5, calories: 180 },
        { id: 'eggs', quantity: 2, calories: 140 }
      ]
    );
  });

  it('collapses the same free-text name regardless of spacing', () => {
    assert.equal(recentlyEatenKey({ foodId: null, nameSnapshot: '  Chicken  Breast ' }), 'name:chicken breast');
    const foods = dedupeRecentlyEaten([
      row({ id: 'a', nameSnapshot: 'Chicken breast', createdAt: new Date('2026-12-01T00:00:00Z'), calories: 200 }),
      row({ id: 'b', nameSnapshot: '  chicken   breast ', createdAt: new Date('2026-12-02T00:00:00Z'), calories: 220 })
    ]);
    assert.equal(foods.length, 1);
    assert.equal(foods[0]?.id, 'b');
    assert.equal(foods[0]?.calories, 220);
  });

  it('does not merge different foods that share no food id', () => {
    const foods = dedupeRecentlyEaten([
      row({ id: 'a', foodId: 'a', nameSnapshot: 'Apple', createdAt: new Date('2026-12-02T00:00:00Z') }),
      row({ id: 'b', foodId: 'b', nameSnapshot: 'Apple', createdAt: new Date('2026-12-01T00:00:00Z') })
    ]);
    assert.equal(foods.length, 2);
  });
});
