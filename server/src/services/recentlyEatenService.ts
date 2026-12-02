import { MealItemType } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { addUtcDays } from '../utils/dates.js';
import { n } from '../utils/numbers.js';

/** Inclusive window: today and the previous 29 calendar days. */
export const RECENTLY_EATEN_DAYS = 30;
const RECENTLY_EATEN_LIMIT = 25;
const RECENTLY_EATEN_SCAN = 1000;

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

export type RecentlyEatenRow = {
  id: string;
  foodId: string | null;
  nameSnapshot: string;
  quantity: unknown;
  unit: string;
  calories: unknown;
  protein: unknown;
  carbs: unknown;
  fat: unknown;
  createdAt: Date;
};

export function recentlyEatenSince(today: Date) {
  return addUtcDays(today, -(RECENTLY_EATEN_DAYS - 1));
}

export function recentlyEatenKey(item: { foodId?: string | null; nameSnapshot: string }) {
  const foodId = item.foodId?.trim();
  if (foodId) return `food:${foodId}`;
  return `name:${item.nameSnapshot.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

/** Most recent log wins. Repeats collapse to one row, keeping that log's portion. */
export function dedupeRecentlyEaten(items: RecentlyEatenRow[], limit = RECENTLY_EATEN_LIMIT): RecentlyEatenFood[] {
  const sorted = [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const seen = new Set<string>();
  const foods: RecentlyEatenFood[] = [];

  for (const item of sorted) {
    const name = item.nameSnapshot.trim();
    if (!name) continue;
    const key = recentlyEatenKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    foods.push({
      id: item.id,
      foodId: item.foodId,
      name,
      quantity: n(item.quantity),
      unit: item.unit,
      calories: n(item.calories),
      protein: n(item.protein),
      carbs: n(item.carbs),
      fat: n(item.fat)
    });
    if (foods.length >= limit) break;
  }

  return foods;
}

export async function listRecentlyEaten(userId: string, today: Date) {
  const since = recentlyEatenSince(today);
  const items = await prisma.mealItem.findMany({
    where: {
      type: MealItemType.ACTUAL,
      meal: {
        userId,
        dailyLog: { date: { gte: since, lte: today } }
      }
    },
    orderBy: { createdAt: 'desc' },
    take: RECENTLY_EATEN_SCAN,
    select: {
      id: true,
      foodId: true,
      nameSnapshot: true,
      quantity: true,
      unit: true,
      calories: true,
      protein: true,
      carbs: true,
      fat: true,
      createdAt: true
    }
  });
  return dedupeRecentlyEaten(items);
}
