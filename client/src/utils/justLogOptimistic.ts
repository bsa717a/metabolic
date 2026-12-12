import type { MealSlot } from './mealSlots';

export type ActualMacros = {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

export type PendingActual = ActualMacros & {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  foodId?: string | null;
  slot: MealSlot;
  /** True after the server accepted the item, until a refresh that includes it lands. */
  saved: boolean;
};

export const EMPTY_ACTUALS: ActualMacros = { calories: 0, protein: 0, carbs: 0, fat: 0 };

export function sumActuals(items: ActualMacros[]): ActualMacros {
  return items.reduce<ActualMacros>(
    (sum, item) => ({
      calories: sum.calories + (Number(item.calories) || 0),
      protein: sum.protein + (Number(item.protein) || 0),
      carbs: sum.carbs + (Number(item.carbs) || 0),
      fat: sum.fat + (Number(item.fat) || 0)
    }),
    { ...EMPTY_ACTUALS }
  );
}

/** Ignore a second tap while a save is already in flight. */
export function claimFoodSave(lock: { current: boolean }): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

/**
 * Add pending macros onto actuals only. Targets stay on the log so a quick log
 * cannot move the rings' goals.
 */
export function withPendingActuals<
  T extends {
    caloriesActual: number | string;
    calorieTarget: number | string;
    proteinActual: number | string;
    proteinTarget: number | string;
    carbsActual: number | string;
    carbTarget: number | string;
    fatActual: number | string;
    fatTarget: number | string;
  }
>(log: T, pending: ActualMacros): T {
  return {
    ...log,
    caloriesActual: Number(log.caloriesActual) + pending.calories,
    proteinActual: Number(log.proteinActual) + pending.protein,
    carbsActual: Number(log.carbsActual) + pending.carbs,
    fatActual: Number(log.fatActual) + pending.fat
  };
}

/**
 * When the server list grows, drop that many saved pendings (oldest first).
 * Unsaved pendings stay so a failed refresh cannot hide a tap that has not landed.
 */
export function reconcileSavedPending(
  pending: PendingActual[],
  previousServerCount: number,
  serverCount: number
): { pending: PendingActual[]; serverCount: number } {
  if (serverCount <= previousServerCount) return { pending, serverCount };
  const growth = serverCount - previousServerCount;
  let remaining = growth;
  const next = pending.filter((item) => {
    if (!item.saved || remaining === 0) return true;
    remaining -= 1;
    return false;
  });
  return { pending: next, serverCount };
}
