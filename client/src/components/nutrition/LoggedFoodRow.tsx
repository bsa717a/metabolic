import { useState } from 'react';
import { Pencil } from 'lucide-react';
import { createPortal } from 'react-dom';
import type { LoggedFoodEditor } from '../../hooks/useLoggedFoodEditor';
import type { MealItem } from '../../types';
import { MAX_LOGGED_AMOUNT, MIN_LOGGED_AMOUNT, validLoggedAmount } from '../../utils/loggedFoodAmount';
import { portionStep } from '../../utils/portionDisplay';
import { Button } from '../ui/Button';

export function LoggedFoodRow({ item, editor, className, compact = false }: {
  item: MealItem;
  editor: LoggedFoodEditor;
  className?: string;
  /** Amount and calories only, for the meal sections on the home card. */
  compact?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const unit = item.unit?.trim() || 'serving';
  const quantity = Number(draft);
  const step = portionStep(unit, item.nameSnapshot);

  function stepAmount(direction: number) {
    const next = Number((quantity + direction * step).toFixed(2));
    setDraft(String(Math.min(MAX_LOGGED_AMOUNT, Math.max(MIN_LOGGED_AMOUNT, next))));
  }

  function submit(amount: number | null) {
    if (editor.busy) return;
    setDraft(null);
    void editor.save(item, amount);
  }

  return (
    <div className={className}>
      <button
        type="button"
        className={`flex w-full items-center justify-between gap-2 text-left text-app-text disabled:opacity-60 ${
          compact ? 'py-1.5' : 'rounded-xl px-3 py-2 hover:bg-app-muted'
        }`}
        onClick={() => setDraft((current) => current === null ? String(Number(item.quantity)) : null)}
        aria-label={`Edit amount for ${item.nameSnapshot}`}
        aria-expanded={draft !== null}
        disabled={editor.busy}
      >
        <span className="min-w-0">
          <span className={`block font-semibold ${compact ? 'text-sm' : ''}`}>{item.nameSnapshot}</span>
          <span className="block text-xs text-app-text-muted">
            {Number(item.quantity)} {unit}
            {!compact && <> · {Math.round(Number(item.calories))} kcal · {Math.round(Number(item.protein))}g P · {Math.round(Number(item.carbs))}g C · {Math.round(Number(item.fat))}g F</>}
          </span>
        </span>
        {compact ? (
          <span className="shrink-0 text-[13px] text-app-text-muted">{Math.round(Number(item.calories))} cal</span>
        ) : (
          <Pencil size={14} className="shrink-0 text-app-text-muted" aria-hidden />
        )}
      </button>
      {draft !== null && (
        <div className="space-y-3 border-t border-app-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" aria-label="Decrease amount" disabled={editor.busy} onClick={() => stepAmount(-1)}>−</Button>
            <input
              type="number"
              inputMode="decimal"
              aria-label={`Amount in ${unit} for ${item.nameSnapshot}`}
              min={MIN_LOGGED_AMOUNT}
              max={MAX_LOGGED_AMOUNT}
              step="0.01"
              value={draft}
              disabled={editor.busy}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && validLoggedAmount(quantity) && quantity !== Number(item.quantity)) submit(quantity);
                if (event.key === 'Escape') setDraft(null);
              }}
              className="w-24 rounded-xl border border-app-border bg-app-surface px-3 py-2 text-app-text"
            />
            <Button type="button" variant="secondary" aria-label="Increase amount" disabled={editor.busy} onClick={() => stepAmount(1)}>+</Button>
            <span className="text-sm text-app-text-muted">{unit}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={editor.busy || !validLoggedAmount(quantity) || quantity === Number(item.quantity)} onClick={() => submit(quantity)}>Save</Button>
            <Button type="button" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
            <Button type="button" variant="secondary" className="text-red-600" disabled={editor.busy} onClick={() => submit(null)}>Remove</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function LoggedFoodErrorToast({ error }: { error: string | null }) {
  return error && createPortal(
    <p role="alert" className="fixed bottom-4 left-1/2 z-[200] max-w-sm -translate-x-1/2 rounded-2xl border border-app-border bg-app-surface px-4 py-3 text-sm text-red-600 shadow-lg">
      {error}
    </p>,
    document.body
  );
}
