import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, GripVertical, Plus, Search, Trash2, X } from 'lucide-react';
import type { ExerciseCatalogItem, ExercisePlanTemplate, ExerciseTemplateItem } from '../../types';
import { api } from '../../services/api';
import { type DurationUnit, inputToSeconds, secondsToInput } from '../../utils/duration';
import { exercisePlanApi } from '../../utils/exercisePlanApi';
import { Button } from '../ui/Button';
import { NumberInput } from '../ui/NumberInput';
import { DurationChip } from './DurationField';
import { RepSchemeSelect } from './RepSchemeSelect';
import { SpeedSchemeSelect } from './SpeedSchemeSelect';
import { exerciseRequiresGym, filterExerciseCatalog } from '../../utils/exerciseCatalogFilter';

function toInput(value?: number | null) {
  return value == null ? '' : String(value);
}

function parseOptionalNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function reorderIds(ids: string[], fromId: string, toId: string) {
  const fromIndex = ids.indexOf(fromId);
  const toIndex = ids.indexOf(toId);
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return ids;
  const next = [...ids];
  next.splice(fromIndex, 1);
  next.splice(toIndex, 0, fromId);
  return next;
}

function rowTargetId(clientY: number, orderedIds: string[], rowRefs: Map<string, HTMLElement>) {
  for (const id of orderedIds) {
    const el = rowRefs.get(id);
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    // Above the first row, or in the gap before this one. A gap is not a drop target.
    if (clientY < rect.top) return id === orderedIds[0] ? id : null;
    if (clientY <= rect.bottom) return id;
  }
  return orderedIds[orderedIds.length - 1] ?? null;
}

function reconcileOrderedIds(draggedIds: string[], currentIds: string[]) {
  const currentSet = new Set(currentIds);
  const kept = draggedIds.filter((id) => currentSet.has(id));
  const keptSet = new Set(kept);
  return [...kept, ...currentIds.filter((id) => !keptSet.has(id))];
}

/**
 * Inline workout editor that expands under a workout row.
 * Designed for speed: type to find → tap to add with defaults; edit sets/reps
 * on the row; tap ✕ to remove. No drawer, no multi-step add form.
 */
export function InlineWorkoutEditor({
  workoutId,
  clientId,
  onClose,
  onChanged
}: {
  workoutId: string;
  clientId?: string;
  onClose: () => void;
  onChanged: () => void | Promise<void>;
}) {
  const endpoints = useMemo(() => exercisePlanApi(clientId), [clientId]);
  const searchRef = useRef<HTMLInputElement>(null);

  const [workout, setWorkout] = useState<ExercisePlanTemplate | null>(null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [orderedIds, setOrderedIds] = useState<string[]>([]);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const orderedIdsRef = useRef<string[]>([]);
  const activeIdRef = useRef<string | null>(null);
  const onChangedRef = useRef(onChanged);
  const workoutItemsRef = useRef<string[]>([]);
  onChangedRef.current = onChanged;
  workoutItemsRef.current = workout?.items.map((item) => item.id) ?? [];

  const [catalog, setCatalog] = useState<ExerciseCatalogItem[]>([]);
  const [query, setQuery] = useState('');
  const [hideGym, setHideGym] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api<ExercisePlanTemplate>(endpoints.template(workoutId));
      setWorkout(data);
      setName(data.name);
    } catch (err) {
      setWorkout(null);
      setError(err instanceof Error ? err.message : 'Unable to load workout');
    } finally {
      setLoading(false);
    }
  }, [workoutId, endpoints]);

  useEffect(() => {
    void load();
    api<ExerciseCatalogItem[]>('/api/exercises').then(setCatalog).catch(() => setCatalog([]));
  }, [load]);

  useEffect(() => {
    if (activeId) return;
    const ids = workout?.items.map((item) => item.id) ?? [];
    setOrderedIds(ids);
    orderedIdsRef.current = ids;
  }, [workout, activeId]);

  useEffect(() => {
    orderedIdsRef.current = orderedIds;
  }, [orderedIds]);

  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return;

    function handlePointerMove(event: PointerEvent) {
      const draggingId = activeIdRef.current;
      if (!draggingId) return;
      const targetId = rowTargetId(event.clientY, orderedIdsRef.current, rowRefs.current);
      if (!targetId || targetId === draggingId) return;
      setOrderedIds((current) => {
        const next = reorderIds(current, draggingId, targetId);
        orderedIdsRef.current = next;
        return next;
      });
    }

    async function finishDrag() {
      const nextIds = reconcileOrderedIds(orderedIdsRef.current, workoutItemsRef.current);
      orderedIdsRef.current = nextIds;
      setOrderedIds(nextIds);
      setActiveId(null);
      activeIdRef.current = null;
      if (nextIds.length === workoutItemsRef.current.length && nextIds.every((id, index) => id === workoutItemsRef.current[index])) {
        return;
      }
      try {
        const updated = await api<ExercisePlanTemplate>(endpoints.templateReorder(workoutId), {
          method: 'POST',
          body: JSON.stringify({ orderedIds: nextIds })
        });
        setWorkout(updated);
        await onChangedRef.current();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to reorder exercises');
        await load();
      }
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [activeId, endpoints, load, workoutId]);

  const inWorkoutIds = useMemo(
    () => new Set(workout?.items.map((item) => item.exerciseId) ?? []),
    [workout]
  );

  const searchResults = useMemo(() => {
    const available = filterExerciseCatalog(catalog, { query, hideGym }).filter(
      (item) => !inWorkoutIds.has(item.id)
    );
    if (!query.trim()) return available.slice(0, 8);
    return available.slice(0, 12);
  }, [catalog, hideGym, query, inWorkoutIds]);

  const searchEmptyMessage = useMemo(() => {
    if (query.trim()) return 'No matching exercises.';
    const visibleCatalog = filterExerciseCatalog(catalog, { hideGym });
    if (visibleCatalog.length === 0) {
      return hideGym ? 'No home-friendly exercises in the catalog.' : 'No exercises in the catalog.';
    }
    return 'All catalog exercises are already in this workout.';
  }, [catalog, hideGym, query]);

  async function handleSaveName() {
    const trimmed = name.trim();
    if (!trimmed || trimmed === workout?.name) return;
    setSavingName(true);
    setError('');
    try {
      const updated = await api<ExercisePlanTemplate>(endpoints.template(workoutId), {
        method: 'PATCH',
        body: JSON.stringify({ name: trimmed })
      });
      setWorkout(updated);
      setName(updated.name);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to rename workout');
    } finally {
      setSavingName(false);
    }
  }

  async function handleQuickAdd(item: ExerciseCatalogItem) {
    setAddingId(item.id);
    setError('');
    try {
      // Always start at 3×10 — even for timed moves like plank (user can switch to duration).
      const updated = await api<ExercisePlanTemplate>(endpoints.templateItems(workoutId), {
        method: 'POST',
        body: JSON.stringify({
          exerciseId: item.id,
          sets: 3,
          reps: '10',
          durationSeconds: null,
          weight: null
        })
      });
      setWorkout(updated);
      setQuery('');
      setSearchOpen(false);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add exercise');
    } finally {
      setAddingId(null);
    }
  }

  async function handlePatchItem(
    item: ExerciseTemplateItem,
    patch: {
      sets?: number | null;
      reps?: string | null;
      speed?: string | null;
      durationSeconds?: number | null;
      weight?: number | null;
    }
  ) {
    setError('');
    try {
      const updated = await api<ExercisePlanTemplate>(endpoints.templateItem(item.id), {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      setWorkout(updated);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update exercise');
      await load();
    }
  }

  async function handleRemoveItem(item: ExerciseTemplateItem) {
    setRemovingId(item.id);
    setError('');
    try {
      await api(endpoints.templateItem(item.id), { method: 'DELETE' });
      await load();
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove exercise');
    } finally {
      setRemovingId(null);
    }
  }

  async function handleDeleteWorkout() {
    if (!window.confirm(`Delete "${workout?.name}"? Days using it in your routine will become rest days.`)) {
      return;
    }
    setDeleting(true);
    setError('');
    try {
      await api(endpoints.template(workoutId), { method: 'DELETE' });
      await onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete workout');
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return <p className="px-1 py-3 text-sm text-app-text-muted">Loading workout…</p>;
  }

  if (!workout) {
    return <p className="px-1 py-3 text-sm text-red-600">{error || 'Workout not found.'}</p>;
  }

  return (
    <div className="space-y-4 border-t border-app-border bg-app-surface/60 px-3 py-4 sm:px-4">
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => void handleSaveName()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              (event.target as HTMLInputElement).blur();
            }
          }}
          aria-label="Workout name"
          className="min-w-0 flex-1 rounded-xl border border-app-border bg-app-surface px-3 py-2 text-sm font-semibold text-app-text"
        />
        {savingName && <span className="text-xs text-app-text-muted">Saving…</span>}
      </div>

      {/* One-field add: search → tap result → done */}
      <div className="relative">
        <label className="mb-2 flex items-center gap-1.5 text-xs text-app-text-muted">
          <input type="checkbox" checked={hideGym} onChange={(event) => setHideGym(event.target.checked)} />
          Hide gym exercises
        </label>
        <div className="flex items-center gap-2 rounded-2xl border border-dashed border-brand-green/40 bg-brand-green/5 px-3 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-brand-green" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => {
              // Delay so a result tap (mousedown → click) still registers.
              window.setTimeout(() => setSearchOpen(false), 150);
            }}
            placeholder="Type an exercise and tap to add…"
            className="min-w-0 flex-1 bg-transparent text-sm text-app-text outline-none placeholder:text-app-text-muted"
            autoComplete="off"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              className="text-app-text-muted hover:text-app-text"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {searchOpen && (
          <ul className="absolute left-0 right-0 z-50 mt-1 max-h-56 overflow-y-auto rounded-2xl border border-app-border bg-app-surface shadow-lg">
            {searchResults.length === 0 ? (
              <li className="px-3 py-3 text-sm text-app-text-muted">
                {searchEmptyMessage}
              </li>
            ) : (
              searchResults.map((item) => {
                const busy = addingId === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      disabled={busy || addingId != null || activeId != null}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => void handleQuickAdd(item)}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-brand-green/10 disabled:opacity-60"
                    >
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-green/15 text-brand-green">
                        {busy ? (
                          <span className="text-[10px] font-bold">…</span>
                        ) : (
                          <Plus className="h-4 w-4" />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-app-text">
                          {item.name}
                          {exerciseRequiresGym(item) && (
                            <span className="ml-2 text-xs font-normal uppercase text-app-text-muted">Gym</span>
                          )}
                        </span>
                        <span className="block text-xs text-app-text-muted">Adds as 3×10</span>
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        )}
      </div>

      {/* Exercise list — edit in place, remove with one tap */}
      <div className="space-y-2">
        {workout.items.length === 0 ? (
          <p className="rounded-xl bg-app-muted/50 px-3 py-4 text-center text-sm text-app-text-muted">
            Empty workout — search above and tap an exercise to add it.
          </p>
        ) : (
          <>
          <p className="text-xs text-app-text-muted">Drag the handle to reorder exercises.</p>
          <ul className="space-y-2">
            {orderedIds
              .map((itemId) => workout.items.find((item) => item.id === itemId))
              .filter((item): item is ExerciseTemplateItem => Boolean(item))
              .map((item, index) => (
                <ExerciseRow
                  key={item.id}
                  index={index + 1}
                  item={item}
                  busy={removingId === item.id}
                  dragging={activeId === item.id}
                  listDragging={Boolean(activeId)}
                  setRowRef={(node) => {
                    if (node) rowRefs.current.set(item.id, node);
                    else rowRefs.current.delete(item.id);
                  }}
                  onReorderPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.preventDefault();
                    event.currentTarget.setPointerCapture(event.pointerId);
                    setActiveId(item.id);
                    activeIdRef.current = item.id;
                  }}
                  onRemove={() => void handleRemoveItem(item)}
                  onPatch={(patch) => void handlePatchItem(item, patch)}
                />
              ))}
          </ul>
          </>
        )}
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <Button type="button" variant="secondary" onClick={onClose}>
          <Check className="mr-1 inline h-4 w-4" />
          Done
        </Button>
        <button
          type="button"
          disabled={deleting}
          onClick={() => void handleDeleteWorkout()}
          className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {deleting ? 'Deleting…' : 'Delete workout'}
        </button>
      </div>
    </div>
  );
}

function ExerciseRow({
  index,
  item,
  busy,
  dragging,
  listDragging,
  setRowRef,
  onReorderPointerDown,
  onRemove,
  onPatch
}: {
  index: number;
  item: ExerciseTemplateItem;
  busy: boolean;
  dragging: boolean;
  listDragging: boolean;
  setRowRef: (node: HTMLLIElement | null) => void;
  onReorderPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
  onRemove: () => void;
  onPatch: (patch: {
    sets?: number | null;
    reps?: string | null;
    speed?: string | null;
    durationSeconds?: number | null;
    weight?: number | null;
  }) => void;
}) {
  // Always expose sets/reps AND duration (like the previous editors) — some exercises
  // (planks, carries, cardio) are timed instead of (or in addition to) rep-based.
  const initialDuration = secondsToInput(item.durationSeconds);
  const [sets, setSets] = useState(toInput(item.sets));
  const [reps, setReps] = useState(item.reps ?? null);
  const [speed, setSpeed] = useState<string | null>(item.speed ?? null);
  const [durationValue, setDurationValue] = useState(initialDuration.value);
  const [durationUnit, setDurationUnit] = useState<DurationUnit>(initialDuration.unit);
  const [weight, setWeight] = useState(toInput(item.weight));

  useEffect(() => {
    const next = secondsToInput(item.durationSeconds);
    setSets(toInput(item.sets));
    setReps(item.reps ?? null);
    setSpeed(item.speed ?? null);
    setDurationValue(next.value);
    setDurationUnit(next.unit);
    setWeight(toInput(item.weight));
  }, [item.id, item.sets, item.reps, item.speed, item.durationSeconds, item.weight]);

  function commit(
    next: {
      reps?: string | null;
      speed?: string | null;
      unit?: DurationUnit;
      durationValue?: string;
    } = {}
  ) {
    const nextSets = parseOptionalNumber(sets);
    const nextReps = next.reps !== undefined ? next.reps : reps;
    const nextSpeed = next.speed !== undefined ? next.speed : speed;
    const unit = next.unit ?? durationUnit;
    const value = next.durationValue ?? durationValue;
    const nextSeconds = inputToSeconds(value, unit);
    const nextWeight = parseOptionalNumber(weight);
    if (
      nextSets === (item.sets ?? null) &&
      nextReps === (item.reps ?? null) &&
      nextSpeed === (item.speed ?? null) &&
      nextSeconds === (item.durationSeconds ?? null) &&
      nextWeight === (item.weight == null ? null : Number(item.weight))
    ) {
      return;
    }
    onPatch({
      sets: nextSets,
      reps: nextReps,
      speed: nextSpeed,
      durationSeconds: nextSeconds,
      weight: nextWeight
    });
  }

  return (
    <li
      ref={setRowRef}
      className={`rounded-2xl border bg-app-surface py-2.5 pl-1 pr-3 ${
        dragging ? 'border-blue-400 ring-2 ring-blue-100' : 'border-app-border'
      }`}
    >
      <div className="flex items-center gap-1">
        <div
          role="button"
          tabIndex={0}
          aria-label={`Reorder ${item.exercise.name}`}
          title="Drag to reorder"
          className="flex shrink-0 touch-none cursor-grab items-center self-stretch rounded-lg px-1 text-app-text-muted hover:bg-app-muted hover:text-app-text active:cursor-grabbing"
          onPointerDown={onReorderPointerDown}
        >
          <GripVertical size={18} />
        </div>
        <span className="w-5 shrink-0 text-xs font-bold tabular-nums text-app-text-muted">{index}</span>
        <div className={`flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-2 ${listDragging ? 'pointer-events-none select-none' : ''}`}>
          <p className="min-w-[7rem] flex-1 truncate text-sm font-semibold text-app-text">
            {item.exercise.name}
          </p>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <NumberChip label="sets" value={sets} onChange={setSets} onCommit={() => commit()} ariaLabel="Sets" optional />
            <span className="text-xs text-app-text-muted">×</span>
            <label className="inline-flex flex-col items-center rounded-lg border border-app-border bg-app-muted/40 px-1.5 py-1">
              <RepSchemeSelect
                value={reps}
                onChange={(next) => {
                  setReps(next);
                  commit({ reps: next });
                }}
                className="w-[5.5rem] bg-transparent text-center text-sm font-semibold text-app-text outline-none"
              />
              <span className="text-[10px] font-medium uppercase tracking-wide text-app-text-muted">reps</span>
            </label>
            <label className="inline-flex flex-col items-center rounded-lg border border-app-border bg-app-muted/40 px-1.5 py-1">
              <SpeedSchemeSelect
                value={speed}
                onChange={(next) => {
                  setSpeed(next);
                  commit({ speed: next });
                }}
                className="w-14 bg-transparent text-center text-sm font-semibold text-app-text outline-none"
              />
              <span className="text-[10px] font-medium uppercase tracking-wide text-app-text-muted">speed</span>
            </label>
            <DurationChip
              value={durationValue}
              unit={durationUnit}
              onChangeValue={setDurationValue}
              onChangeUnit={(next, converted) => {
                setDurationValue(converted);
                setDurationUnit(next);
                commit({ unit: next, durationValue: converted });
              }}
              onCommit={() => commit()}
              optional
            />
            <NumberChip
              label="lb"
              value={weight}
              onChange={setWeight}
              onCommit={() => commit()}
              ariaLabel="Weight"
              optional
            />
          </div>
        </div>
        <button
          type="button"
          aria-label={`Remove ${item.exercise.name}`}
          disabled={busy}
          onClick={onRemove}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-app-text-muted transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-950/40"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}

function NumberChip({
  label,
  value,
  onChange,
  onCommit,
  ariaLabel,
  optional
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  ariaLabel: string;
  optional?: boolean;
}) {
  return (
    <label className="inline-flex items-center gap-1 rounded-lg bg-app-muted/70 px-2 py-1">
      <NumberInput
        inputMode="numeric"
        aria-label={ariaLabel}
        value={value}
        placeholder={optional ? '—' : '0'}
        onChange={onChange}
        onBlur={onCommit}
        className="w-10 bg-transparent text-center text-sm font-semibold tabular-nums text-app-text outline-none"
      />
      <span className="text-[10px] font-medium uppercase tracking-wide text-app-text-muted">{label}</span>
    </label>
  );
}
