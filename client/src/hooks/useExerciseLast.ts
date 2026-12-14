import { useEffect } from 'react';
import { api } from '../services/api';
import type { LastExerciseLift } from '../types';

/** Server cap on ids per request. */
const MAX_EXERCISE_IDS = 50;

/**
 * Loads the last logged weight for each exercise, once per date and set of exercises.
 * Best effort: when it fails the workout simply starts from the planned weights.
 */
export function useExerciseLast(
  date: string,
  exerciseIds: Array<string | null | undefined>,
  onLoaded: (lifts: LastExerciseLift[]) => void
) {
  const idsKey = [...new Set(exerciseIds.filter(Boolean))].sort().slice(0, MAX_EXERCISE_IDS).join(',');

  useEffect(() => {
    if (!idsKey) return;
    let cancelled = false;
    const params = new URLSearchParams({ exerciseIds: idsKey, before: date });
    api<LastExerciseLift[]>(`/api/exercise-history/last?${params}`)
      .then((lifts) => {
        if (!cancelled && Array.isArray(lifts)) onLoaded(lifts);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [date, idsKey, onLoaded]);
}
