import { notifyMealActivity } from './mealActivity.js';

/**
 * Badge and level evaluation reads the user's history and then writes each badge
 * one query at a time. The meal item is already stored, so the POST must not wait
 * for that. Failures are logged; they do not roll back the food.
 */
export function scheduleMealActivity(
  userId: string,
  mealId: string,
  notify: typeof notifyMealActivity = notifyMealActivity
) {
  const started = Date.now();
  void notify(userId, mealId)
    .then(() => {
      console.info(`[addMealItem] activity ${Date.now() - started}ms meal=${mealId}`);
    })
    .catch((error: unknown) => {
      console.error(`[addMealItem] activity failed after ${Date.now() - started}ms meal=${mealId}`, error);
    });
}
