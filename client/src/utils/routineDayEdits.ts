import type {
  ExerciseRoutineDayExtra,
  ExerciseRoutineDayItemOverride,
  ExerciseTemplateItem
} from '../types';

export type RoutineDayExerciseView = {
  key: string;
  name: string;
  exerciseId: string;
  imageUrl: string | null;
  howToVideoUrl: string | null;
  sets: number | null;
  reps: string | null;
  speed: string | null;
  durationSeconds: number | null;
  distance: number | null;
  weight: number | null;
  source: 'template' | 'extra';
  templateItemId?: string;
  extraId?: string;
};

/** Rest is a weekday with no plan workout and no exercises added on this routine. */
export function routineWeekdayIsRest(day: {
  templateId: string | null;
  extras?: unknown[] | null;
} | null | undefined): boolean {
  if (!day || day.templateId != null) return false;
  return (day.extras?.length ?? 0) === 0;
}

function mergeOverride(
  item: ExerciseTemplateItem,
  overrides: ExerciseRoutineDayItemOverride[]
): ExerciseTemplateItem {
  const override = overrides.find((entry) => entry.templateItemId === item.id);
  if (!override) return item;
  return {
    ...item,
    sets: override.sets !== undefined ? override.sets : item.sets,
    reps: override.reps !== undefined ? override.reps : item.reps,
    speed: override.speed !== undefined ? override.speed : item.speed,
    durationSeconds:
      override.durationSeconds !== undefined ? override.durationSeconds : item.durationSeconds,
    distance: override.distance !== undefined ? override.distance : item.distance,
    weight: override.weight !== undefined ? override.weight : item.weight
  };
}

function viewFromTemplate(item: ExerciseTemplateItem): RoutineDayExerciseView {
  return {
    key: `template:${item.id}`,
    name: item.exercise.name,
    exerciseId: item.exerciseId,
    imageUrl: item.exercise.imageUrl ?? null,
    howToVideoUrl: item.exercise.howToVideoUrl ?? null,
    sets: item.sets ?? null,
    reps: item.reps ?? null,
    speed: item.speed ?? null,
    durationSeconds: item.durationSeconds ?? null,
    distance: item.distance ?? null,
    weight: item.weight ?? null,
    source: 'template',
    templateItemId: item.id
  };
}

function viewFromExtra(extra: ExerciseRoutineDayExtra): RoutineDayExerciseView {
  return {
    key: `extra:${extra.id}`,
    name: extra.exercise.name,
    exerciseId: extra.exerciseId,
    imageUrl: extra.exercise.imageUrl ?? null,
    howToVideoUrl: extra.exercise.howToVideoUrl ?? null,
    sets: extra.sets ?? null,
    reps: extra.reps ?? null,
    speed: extra.speed ?? null,
    durationSeconds: extra.durationSeconds ?? null,
    distance: extra.distance ?? null,
    weight: extra.weight ?? null,
    source: 'extra',
    extraId: extra.id
  };
}

/**
 * Puts the day's keys in the saved order. Saved keys no longer on the day are
 * dropped, and exercises missing from the saved order go last in default order.
 * Mirrors the server's mergeExerciseOrder, which builds the workout itself.
 */
export function mergeExerciseOrder(defaultKeys: string[], savedOrder?: string[] | null): string[] {
  if (!savedOrder?.length) return defaultKeys;
  const onDay = new Set(defaultKeys);
  const merged = new Set(savedOrder.filter((key) => onDay.has(key)));
  for (const key of defaultKeys) merged.add(key);
  return [...merged];
}

/** Moves one key to a position in the list, clamped to the ends. */
export function moveExerciseKey(keys: string[], key: string, toIndex: number): string[] {
  const fromIndex = keys.indexOf(key);
  const target = Math.max(0, Math.min(keys.length - 1, toIndex));
  if (fromIndex < 0 || fromIndex === target) return keys;
  const next = keys.filter((entry) => entry !== key);
  next.splice(target, 0, key);
  return next;
}

/**
 * Where a dragged row belongs: below every other row whose middle is above the pointer.
 * Using middles keeps gaps between rows and uneven row heights from making rows jump.
 */
export function dragTargetIndex(pointerY: number, otherRows: { top: number; bottom: number }[]): number {
  return otherRows.filter((row) => (row.top + row.bottom) / 2 < pointerY).length;
}

/**
 * Plan exercises still on this weekday, then exercises added only on this routine,
 * unless the weekday has its own saved order.
 */
export function visibleRoutineDayExercises(input: {
  templateItems: ExerciseTemplateItem[] | null;
  excludedTemplateItemIds?: string[] | null;
  itemOverrides?: ExerciseRoutineDayItemOverride[] | null;
  extras?: ExerciseRoutineDayExtra[] | null;
  exerciseOrder?: string[] | null;
}): RoutineDayExerciseView[] {
  const excluded = new Set(input.excludedTemplateItemIds ?? []);
  const overrides = input.itemOverrides ?? [];
  const fromTemplate = (input.templateItems ?? [])
    .filter((item) => !excluded.has(item.id))
    .map((item) => viewFromTemplate(mergeOverride(item, overrides)));
  const fromExtras = [...(input.extras ?? [])]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map(viewFromExtra);
  const rows = [...fromTemplate, ...fromExtras];
  if (!input.exerciseOrder?.length) return rows;
  const byKey = new Map(rows.map((row) => [row.key, row]));
  return mergeExerciseOrder([...byKey.keys()], input.exerciseOrder).map((key) => byKey.get(key)!);
}
