import { describe, expect, it } from 'vitest';
import type { Meal, MealItem } from '../types';
import type { PendingActual } from './justLogOptimistic';
import { defaultMealSlot, groupLoggedFood, type MealSlot } from './mealSlots';

const DAY = '2026-12-12';

/** Local clock time, whatever timezone the tests run in. */
function at(hour: number, minute = 0, day = 12) {
  return new Date(2026, 11, day, hour, minute);
}

function food(name: string, calories: number, overrides: Partial<MealItem> = {}): MealItem {
  return {
    id: name, type: 'ACTUAL', nameSnapshot: name, quantity: 1, unit: 'serving',
    calories, protein: 0, carbs: 0, fat: 0, createdAt: at(12).toISOString(), ...overrides
  };
}

function meal(name: string, items: MealItem[], plannedTime?: string): Meal {
  return { id: name, name, mealNumber: 1, plannedTime, status: 'PLANNED', items } as Meal;
}

function names(meals: Meal[], pending: PendingActual[] = []) {
  return Object.fromEntries(
    groupLoggedFood(meals, pending, DAY).map((section) => [section.slot, section.items.map((item) => item.nameSnapshot)])
  );
}

describe('defaultMealSlot', () => {
  it.each<[number, number, MealSlot]>([
    [0, 0, 'SNACK'],
    [4, 59, 'SNACK'],
    [5, 0, 'BREAKFAST'],
    [10, 59, 'BREAKFAST'],
    [11, 0, 'LUNCH'],
    [13, 59, 'LUNCH'],
    [14, 0, 'SNACK'],
    [16, 59, 'SNACK'],
    [17, 0, 'DINNER'],
    [23, 59, 'DINNER']
  ])('%i:%i is %s', (hour, minute, slot) => {
    expect(defaultMealSlot(at(hour, minute))).toBe(slot);
  });
});

describe('groupLoggedFood', () => {
  it('always returns the four sections in order', () => {
    expect(groupLoggedFood([], [], DAY).map(({ label, calories }) => [label, calories])).toEqual([
      ['Breakfast', 0], ['Lunch', 0], ['Dinner', 0], ['Snacks', 0]
    ]);
  });

  it('adds up logged food only, and merges every snack meal', () => {
    const sections = groupLoggedFood(
      [
        meal('Breakfast', [food('Eggs', 140), food('Planned oats', 300, { type: 'PLANNED' })]),
        meal('Morning Snack', [food('Apple', 95)]),
        meal('Evening Snack', [food('Almonds', 165)])
      ],
      [],
      DAY
    );
    expect(sections.map((section) => section.calories)).toEqual([140, 0, 0, 260]);
  });

  it('accepts decimals sent as strings', () => {
    const eggs = food('Eggs', '140.50' as unknown as number);
    expect(groupLoggedFood([meal('Breakfast', [eggs])], [], DAY)[0]!.calories).toBe(140.5);
  });

  it('places other meal names by name, then planned time', () => {
    expect(
      names([
        meal('Pre-dinner snack', [food('Nuts', 1)], '17:00'),
        meal('Supper', [food('Stew', 1)], '12:00'),
        meal('Brunch', [food('Waffle', 1)], '10:30'),
        meal('Meal 4', [food('Wrap', 1)], '1:00 PM')
      ])
    ).toEqual({ BREAKFAST: ['Waffle'], LUNCH: ['Wrap'], DINNER: ['Stew'], SNACK: ['Nuts'] });
  });

  it('splits a legacy "Logged today" meal by when each food was logged, ignoring its planned time', () => {
    const legacy = meal(' Logged Today ', [
      food('Toast', 1, { createdAt: at(8).toISOString() }),
      food('Salad', 1, { createdAt: at(12, 30).toISOString() }),
      food('Steak', 1, { createdAt: at(19).toISOString() }),
      food('Filled in next day', 1, { createdAt: at(8, 0, 13).toISOString() }),
      food('No time', 1, { createdAt: undefined })
    ], '12:00');
    expect(names([legacy])).toEqual({
      BREAKFAST: ['Toast'], LUNCH: ['Salad'], DINNER: ['Steak'], SNACK: ['No time', 'Filled in next day']
    });
  });

  it('never drops or repeats a logged food', () => {
    const odd = ['', 'New meal', 'Meal 7', 'Logged today', 'Post-workout', 'Brunch', 'Lunch 2'];
    const meals = odd.map((name, index) => meal(name, [food(`food-${index}`, 10)], index % 2 ? 'whenever' : undefined));
    const sections = groupLoggedFood(meals, [], DAY);
    expect(sections.flatMap((section) => section.items.map((item) => item.id)).sort()).toEqual(
      odd.map((_, index) => `food-${index}`)
    );
    expect(sections.reduce((sum, section) => sum + section.calories, 0)).toBe(70);
  });

  it('counts food still being saved in the meal it was added to', () => {
    const pending: PendingActual = {
      id: 'p', name: 'Soup', quantity: 1, unit: 'cup', calories: 200, protein: 0, carbs: 0, fat: 0, saved: false, slot: 'LUNCH'
    };
    const lunch = groupLoggedFood([meal('Lunch', [food('Rice', 215)])], [pending], DAY)[1]!;
    expect(lunch.pending).toEqual([pending]);
    expect(lunch.calories).toBe(415);
  });
});
