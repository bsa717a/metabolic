export type RecentlyEatenFood = {
  id: string;
  foodId: string | null;
  name: string;
  quantity: number;
  unit: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

/** Portion and calories for one recently eaten row, on a single line. */
export function formatLoggedPortion(quantity: number, unit: string, calories: number) {
  const amount = Number.isFinite(quantity) ? String(Math.round(quantity * 100) / 100) : '';
  const portion = [amount, unit.trim()].filter(Boolean).join(' ');
  const kcal = Number.isFinite(calories) ? Math.round(calories) : 0;
  return portion ? `${portion} · ${kcal} kcal` : `${kcal} kcal`;
}
