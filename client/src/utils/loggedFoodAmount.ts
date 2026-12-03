import type { Meal, MealItem } from '../types';
import { EMPTY_ACTUALS, type ActualMacros } from './justLogOptimistic';

export const MIN_LOGGED_AMOUNT = 0.01;
export const MAX_LOGGED_AMOUNT = 10000;
const macroFields = ['calories', 'protein', 'carbs', 'fat'] as const;

export function validLoggedAmount(quantity: number) {
  return quantity >= MIN_LOGGED_AMOUNT && quantity <= MAX_LOGGED_AMOUNT && Number(quantity.toFixed(2)) === quantity;
}

export function scaleLoggedFood(item: MealItem, quantity: number): MealItem {
  const factor = Number(item.quantity) > 0 ? quantity / Number(item.quantity) : 0;
  return {
    ...item,
    quantity,
    calories: Number((Number(item.calories) * factor).toFixed(2)),
    protein: Number((Number(item.protein) * factor).toFixed(2)),
    carbs: Number((Number(item.carbs) * factor).toFixed(2)),
    fat: Number((Number(item.fat) * factor).toFixed(2))
  };
}

export type LoggedFoodChanges = ReadonlyMap<string, { original: MealItem; replacement: MealItem | null }>;

export function currentFoodChange(item: MealItem, changes: LoggedFoodChanges) {
  const change = changes.get(item.id);
  if (!change) return undefined;
  const original = change.original;
  if (item.updatedAt && original.updatedAt && item.updatedAt !== original.updatedAt) return undefined;
  if (Number(item.quantity) !== Number(original.quantity)) return undefined;
  if (macroFields.some((field) => Number(item[field]) !== Number(original[field]))) return undefined;
  return change;
}

export function applyLoggedFoodChanges(meal: Meal, changes: LoggedFoodChanges) {
  const delta: ActualMacros = { ...EMPTY_ACTUALS };
  let changed = false;
  const items = (meal.items ?? []).flatMap((item) => {
    const change = currentFoodChange(item, changes);
    if (!change) return [item];
    changed = true;
    for (const field of macroFields) {
      delta[field] += Number(change.replacement?.[field] ?? 0) - Number(item[field]);
    }
    return change.replacement ? [change.replacement] : [];
  });
  return {
    delta,
    meal: changed ? {
      ...meal,
      items,
      actualCalories: Number(meal.actualCalories) + delta.calories,
      actualProtein: Number(meal.actualProtein) + delta.protein,
      actualCarbs: Number(meal.actualCarbs) + delta.carbs,
      actualFat: Number(meal.actualFat) + delta.fat
    } : meal
  };
}
