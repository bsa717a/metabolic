import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import type { Meal } from '../types';

type DayMeals = { date: string; meals: Meal[] | null; error: string | null };

/**
 * Meals for a past day, or nothing while `date` is null. Only reads: browsing back does not
 * create a log for a day the user never opened. Results carry their date, so a slow response for
 * one day can never show under another.
 */
export function useDayMeals(date: string | null) {
  const [loaded, setLoaded] = useState<DayMeals | null>(null);
  const currentDate = useRef(date);
  const latestRequest = useRef(0);

  const reload = useCallback(async () => {
    if (!date || currentDate.current !== date) return false;
    const request = ++latestRequest.current;
    const isLatest = () => currentDate.current === date && latestRequest.current === request;
    try {
      const meals = await api<Meal[]>(`/api/daily-logs/${date}/meals`, { cache: 'no-store' });
      if (!isLatest()) return false;
      setLoaded({ date, meals, error: null });
      return true;
    } catch (err) {
      if (isLatest()) {
        const error = err instanceof Error ? err.message : 'Could not load that day.';
        // A failed refresh keeps the food already on screen.
        setLoaded((current) => ({ date, meals: current?.date === date ? current.meals : null, error }));
      }
      return false;
    }
  }, [date]);

  useEffect(() => {
    currentDate.current = date;
    if (!date) return;
    const refresh = () => void reload();
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    refresh();
    window.addEventListener('nutrition-meals-updated', refresh);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      window.removeEventListener('nutrition-meals-updated', refresh);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, [date, reload]);

  const day = date && loaded?.date === date ? loaded : null;
  return { meals: day?.meals ?? null, error: day?.error ?? null, reload };
}
