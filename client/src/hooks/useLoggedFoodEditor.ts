import { useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import type { MealItem } from '../types';
import { claimFoodSave } from '../utils/justLogOptimistic';
import { scaleLoggedFood, type LoggedFoodChanges } from '../utils/loggedFoodAmount';

export function useLoggedFoodEditor(onChange: () => void | Promise<void | boolean>) {
  const [changes, setChanges] = useState<LoggedFoodChanges>(new Map());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const refresh = useRef(onChange);

  useEffect(() => {
    refresh.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), 4000);
    return () => window.clearTimeout(timer);
  }, [error]);

  async function save(item: MealItem, quantity: number | null) {
    if (!claimFoodSave(lock)) return;
    setBusy(true);
    setError(null);
    const previous = changes.get(item.id);
    const original = previous?.replacement === item ? previous.original : item;

    function replace(replacement: MealItem | null) {
      setChanges((current) => new Map(current).set(item.id, { original, replacement }));
    }

    replace(quantity === null ? null : scaleLoggedFood(item, quantity));
    try {
      try {
        const path = `/api/meal-items/${item.id}`;
        if (quantity === null) {
          await api(path, { method: 'DELETE' });
        } else {
          const saved = await api<MealItem>(`${path}/amount`, {
            method: 'PATCH',
            body: JSON.stringify({ quantity })
          });
          replace(saved);
        }
      } catch (failure) {
        setChanges((current) => {
          const next = new Map(current);
          if (previous && original === previous.original) next.set(item.id, previous);
          else next.delete(item.id);
          return next;
        });
        setError(failure instanceof Error ? failure.message : 'Could not update this food.');
        return;
      }

      try {
        await refresh.current();
      } catch {
        // Keep the server-confirmed item visible until fresh meal data arrives.
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return { changes, save, busy, error };
}

export type LoggedFoodEditor = ReturnType<typeof useLoggedFoodEditor>;
