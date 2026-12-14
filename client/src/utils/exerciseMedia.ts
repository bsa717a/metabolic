import { useSyncExternalStore } from 'react';
import { parseVideoLink } from './videoLink';

export type ExerciseMedia = { imageUrl: string | null; howToVideoUrl: string | null };
type MediaFields = { imageUrl?: string | null; howToVideoUrl?: string | null };

/**
 * Media an admin changed since this page loaded, by catalog exercise id. The same exercise shows in
 * many places, each with its own fetched copy, so a change is shared here instead of refetching them all.
 */
const changed = new Map<string, ExerciseMedia>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Call after every admin save that can change media, so no screen keeps showing the old one. */
export function publishExerciseMedia(exercise: MediaFields & { id: string }) {
  changed.set(exercise.id, {
    imageUrl: exercise.imageUrl ?? null,
    howToVideoUrl: exercise.howToVideoUrl ?? null
  });
  listeners.forEach((listener) => listener());
}

/** The newest media for an exercise: the latest admin change, or else what the screen fetched. */
export function useExerciseMedia(exerciseId: string | null | undefined, fetched: MediaFields): ExerciseMedia {
  const snapshot = () => (exerciseId ? changed.get(exerciseId) : undefined);
  const latest = useSyncExternalStore(subscribe, snapshot, snapshot);
  return latest ?? { imageUrl: fetched.imageUrl ?? null, howToVideoUrl: fetched.howToVideoUrl ?? null };
}

/** The exercise photo, or a still from its YouTube video. */
export function exerciseThumbnailUrl(media: ExerciseMedia): string | null {
  return media.imageUrl ?? parseVideoLink(media.howToVideoUrl)?.thumbnailUrl ?? null;
}
