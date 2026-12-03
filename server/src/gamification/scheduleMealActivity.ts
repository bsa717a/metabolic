import { notifyMealActivity } from './mealActivity.js';

type Notify = typeof notifyMealActivity;

type Slot = {
  running: boolean;
  /** A later save arrived while this user's evaluation was already running. */
  queued: boolean;
  mealId: string;
  notify: Notify;
};

const slots = new Map<string, Slot>();

/**
 * One progression run per user, plus at most one queued rerun that uses the
 * latest meal id. Extra taps while both are occupied do not start more runs.
 * Cloud Run is deployed with CPU always allocated, so this can finish after
 * the response without request-based throttling.
 */
export function scheduleMealActivity(userId: string, mealId: string, notify: Notify = notifyMealActivity) {
  const current = slots.get(userId);
  if (current?.running) {
    current.mealId = mealId;
    current.notify = notify;
    current.queued = true;
    return;
  }

  const slot: Slot = { running: true, queued: false, mealId, notify };
  slots.set(userId, slot);
  void drain(userId, slot);
}

async function drain(userId: string, slot: Slot) {
  try {
    while (true) {
      slot.queued = false;
      const mealId = slot.mealId;
      const notify = slot.notify;
      const started = Date.now();
      try {
        await notify(userId, mealId);
        console.info(`[addMealItem] activity ${Date.now() - started}ms meal=${mealId} user=${userId}`);
      } catch (error: unknown) {
        console.error(`[addMealItem] activity failed after ${Date.now() - started}ms meal=${mealId} user=${userId}`, error);
      }
      // No await between this check and clearing `running`, so a schedule
      // call cannot land in the gap and be dropped.
      if (!slot.queued) break;
    }
  } finally {
    slot.running = false;
    if (slots.get(userId) === slot && !slot.queued) slots.delete(userId);
  }
}
