export const JUST_LOG_MEAL_NAME = 'Logged today';

export type JustLogMealRef = {
  id: string;
  name: string;
  mealNumber: number;
  items?: Array<{ type: string }> | null;
};

export type JustLogMealChoice =
  | { action: 'reuse'; mealId: string }
  | { action: 'create'; name: typeof JUST_LOG_MEAL_NAME; mealNumber: number };

function hasPlannedItems(meal: JustLogMealRef) {
  return (meal.items ?? []).some((item) => item.type === 'PLANNED');
}

/** A catch-all slot we already created. Planned meals are never reused, even if the name matches. */
export function isReusableJustLogMeal(meal: JustLogMealRef) {
  return meal.name.trim().toLowerCase() === JUST_LOG_MEAL_NAME.toLowerCase() && !hasPlannedItems(meal);
}

export function nextJustLogMealNumber(meals: Array<{ mealNumber: number }>) {
  return meals.reduce((max, meal) => Math.max(max, Number(meal.mealNumber) || 0), 0) + 1;
}

/**
 * Reuse a "Logged today" meal with no planned items, or append a new slot.
 * `mealNumber` is always set so the API calls createMeal instead of addBlankMeal.
 */
export function chooseJustLogMeal(meals: JustLogMealRef[]): JustLogMealChoice {
  const existing = meals.find((meal) => isReusableJustLogMeal(meal));
  if (existing) return { action: 'reuse', mealId: existing.id };
  return { action: 'create', name: JUST_LOG_MEAL_NAME, mealNumber: nextJustLogMealNumber(meals) };
}
