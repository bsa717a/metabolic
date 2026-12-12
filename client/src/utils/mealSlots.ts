import { todayKey } from '../services/api';
import type { Meal, MealItem } from '../types';
import type { PendingActual } from './justLogOptimistic';
import { plannedTimeToInputValue } from './plannedTime';

/** Matches the server's MealSlotType, which picks or creates the meal that food is logged to. */
export type MealSlot = 'BREAKFAST' | 'LUNCH' | 'DINNER' | 'SNACK';

export const MEAL_SLOTS: ReadonlyArray<{ slot: MealSlot; label: string; sectionLabel: string }> = [
  { slot: 'BREAKFAST', label: 'Breakfast', sectionLabel: 'Breakfast' },
  { slot: 'LUNCH', label: 'Lunch', sectionLabel: 'Lunch' },
  { slot: 'DINNER', label: 'Dinner', sectionLabel: 'Dinner' },
  { slot: 'SNACK', label: 'Snack', sectionLabel: 'Snacks' }
];

export function mealSlotLabel(slot: MealSlot) {
  return MEAL_SLOTS.find((entry) => entry.slot === slot)!.label;
}

/** The catch-all meal Just log today used before foods were logged to a meal. */
const LEGACY_JUST_LOG_MEAL_NAME = 'logged today';

/**
 * Breakfast 5:00–10:59, Lunch 11:00–13:59, Snack 14:00–16:59, Dinner 17:00–23:59: the bands
 * the server uses to name imported meals. Those leave midnight to 4:59 unnamed; here it is a Snack.
 */
function slotForHour(hour: number): MealSlot {
  if (hour < 5) return 'SNACK';
  if (hour < 11) return 'BREAKFAST';
  if (hour < 14) return 'LUNCH';
  if (hour < 17) return 'SNACK';
  return 'DINNER';
}

/** Meal to log to at this moment, by the device's clock. */
export function defaultMealSlot(now: Date): MealSlot {
  return slotForHour(now.getHours());
}

function slotForMealName(name: string): MealSlot | null {
  const lower = name.toLowerCase();
  // First, so "Pre-dinner snack" is a snack.
  if (lower.includes('snack')) return 'SNACK';
  if (lower.includes('breakfast')) return 'BREAKFAST';
  if (lower.includes('lunch')) return 'LUNCH';
  if (lower.includes('dinner') || lower.includes('supper')) return 'DINNER';
  return null;
}

/**
 * Section for one logged food. The meal's name decides, then its planned time ("Brunch", "Meal 4").
 * A legacy "Logged today" meal holds the whole day, so its foods go by when each was logged. With
 * nothing to go on, including food logged on a different day than it was eaten, it is a Snack.
 */
function slotForLoggedFood(meal: Meal, item: MealItem, date: string): MealSlot {
  const named = slotForMealName(meal.name);
  if (named) return named;

  const plannedTime = plannedTimeToInputValue(meal.plannedTime);
  const isLegacy = meal.name.trim().toLowerCase() === LEGACY_JUST_LOG_MEAL_NAME;
  if (plannedTime && !isLegacy) return slotForHour(Number(plannedTime.split(':')[0]));

  const loggedAt = item.createdAt ? new Date(item.createdAt) : null;
  if (loggedAt && todayKey(loggedAt) === date) return slotForHour(loggedAt.getHours());
  return 'SNACK';
}

export type MealSection = {
  slot: MealSlot;
  label: string;
  items: MealItem[];
  /** Foods still being saved. */
  pending: PendingActual[];
  calories: number;
};

/** Every logged food of the day in exactly one of the four sections, oldest first. */
export function groupLoggedFood(meals: Meal[], pending: PendingActual[], date: string): MealSection[] {
  const logged = meals
    .flatMap((meal) =>
      (meal.items ?? [])
        .filter((item) => item.type === 'ACTUAL')
        .map((item) => ({ item, slot: slotForLoggedFood(meal, item, date) }))
    )
    .sort((a, b) => (a.item.createdAt ?? '').localeCompare(b.item.createdAt ?? ''));

  return MEAL_SLOTS.map(({ slot, sectionLabel }) => {
    const items = logged.filter((entry) => entry.slot === slot).map((entry) => entry.item);
    // Newest pending food is first in the list.
    const saving = pending.filter((item) => item.slot === slot).reverse();
    const calories = [...items, ...saving].reduce((sum, item) => sum + (Number(item.calories) || 0), 0);
    return { slot, label: sectionLabel, items, pending: saving, calories };
  });
}
