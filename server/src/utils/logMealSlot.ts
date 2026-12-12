import type { MealSlotType } from '@prisma/client';
import { matchesMealSlot } from './mealSlotMatch.js';

type SlotMealRef = {
  name: string;
  mealNumber: number;
  status: string;
  items: ReadonlyArray<{ type: string }>;
};

export type SlotMealChoice<T> =
  | { action: 'reuse'; meal: T }
  | { action: 'create'; mealNumber: number; name: string; plannedTime: string };

const NEW_SLOT_MEALS: Record<MealSlotType, { name: string; plannedTime: string }> = {
  BREAKFAST: { name: 'Breakfast', plannedTime: '07:30' },
  LUNCH: { name: 'Lunch', plannedTime: '12:30' },
  SNACK: { name: 'Snack', plannedTime: '15:30' },
  DINNER: { name: 'Dinner', plannedTime: '18:30' }
};

/** By name only. A "Meal 3" planned at noon is not the user's Lunch. "Pre-dinner snack" is a snack. */
function isNamedForSlot(name: string, slot: MealSlotType) {
  if (slot !== 'SNACK' && name.toLowerCase().includes('snack')) return false;
  return matchesMealSlot({ name, plannedTime: null }, slot);
}

/** Lower is better: a meal already being logged to, then one with no plan, then an open planned meal. */
function reuseRank(meal: SlotMealRef) {
  if (meal.status === 'EATEN_AS_PLANNED') return 3;
  if (meal.items.some((item) => item.type === 'ACTUAL')) return 0;
  return meal.items.some((item) => item.type === 'PLANNED') ? 2 : 1;
}

/**
 * Where food logged to Breakfast / Lunch / Dinner / Snack goes. Reuses a meal of that name
 * (including a coach plan's, whose planned items stay as they are), otherwise appends a new meal.
 */
export function chooseMealForSlot<T extends SlotMealRef>(meals: T[], slot: MealSlotType): SlotMealChoice<T> {
  const [match] = meals
    .filter((meal) => isNamedForSlot(meal.name, slot))
    .sort((a, b) => reuseRank(a) - reuseRank(b) || a.mealNumber - b.mealNumber);
  if (match) return { action: 'reuse', meal: match };
  const mealNumber = meals.reduce((max, meal) => Math.max(max, meal.mealNumber), 0) + 1;
  return { action: 'create', mealNumber, ...NEW_SLOT_MEALS[slot] };
}
