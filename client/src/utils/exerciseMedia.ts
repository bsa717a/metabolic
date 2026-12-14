import { useSyncExternalStore } from 'react';
import { isGifUrl, isPosterUrl } from './exerciseImageUrl';
import { parseVideoLink } from './videoLink';
import { useVimeoThumbnail } from './vimeoThumbnail';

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

/** The GIF or photo to show on its own. A poster is only the cover of its video. */
export function exerciseDemoImage(media: ExerciseMedia): string | null {
  return media.howToVideoUrl && isPosterUrl(media.imageUrl) ? null : media.imageUrl;
}

/** Makes a paused video show its first frame. Phones show nothing until a time is asked for. */
export function videoFrameUrl(url: string) {
  return url.includes('#') ? url : `${url}#t=0.1`;
}

export type ExerciseThumbnail = { kind: 'gif' | 'image' | 'video'; url: string };

/** What stands for the exercise in a thumbnail: its image, a still from its link, or its video's first frame. */
export function exerciseThumbnail(media: ExerciseMedia, vimeoStill: string | null = null): ExerciseThumbnail | null {
  if (media.imageUrl) return { kind: isGifUrl(media.imageUrl) ? 'gif' : 'image', url: media.imageUrl };
  if (!media.howToVideoUrl) return null;
  const link = parseVideoLink(media.howToVideoUrl);
  if (!link) return { kind: 'video', url: videoFrameUrl(media.howToVideoUrl) };
  const still = link.thumbnailUrl ?? vimeoStill;
  return still ? { kind: 'image', url: still } : null;
}

/** `visible` holds back the request for a Vimeo still until the thumbnail is on screen. */
export function useExerciseThumbnail(media: ExerciseMedia, visible = true) {
  return exerciseThumbnail(media, useVimeoThumbnail(media.imageUrl ? null : media.howToVideoUrl, visible));
}
