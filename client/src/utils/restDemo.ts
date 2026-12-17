import { useCallback, useState } from 'react';
import { exerciseThumbnail, useExerciseMedia, type ExerciseMedia } from './exerciseMedia';
import { parseVideoLink } from './videoLink';
import { useVimeoThumbnail } from './vimeoThumbnail';
import type { SessionExerciseMeta } from './workoutSession';

/** What the rest screen loops for the next exercise. */
export type RestDemo =
  /** An uploaded video, played muted and looping. */
  | { kind: 'video'; url: string; poster: string | null }
  /** A GIF, photo, or a YouTube / Vimeo still. `link` marks a still that stands for a linked video. */
  | { kind: 'gif' | 'image'; url: string; link: boolean };

/**
 * An uploaded video plays inline. A YouTube or Vimeo link only shows its still: an embedded
 * player is too heavy for a rest screen and could start sound. Otherwise the GIF or photo.
 */
export function restDemo(media: ExerciseMedia, vimeoStill: string | null = null): RestDemo | null {
  const { howToVideoUrl, imageUrl } = media;
  if (howToVideoUrl && !parseVideoLink(howToVideoUrl)) {
    return { kind: 'video', url: howToVideoUrl, poster: imageUrl };
  }
  const still = exerciseThumbnail(media, vimeoStill);
  if (!still) return null;
  return { kind: still.kind === 'gif' ? 'gif' : 'image', url: still.url, link: Boolean(howToVideoUrl) };
}

/**
 * The next exercise's demo, with the latest admin edits. `demo` is null when there is nothing to
 * show or it failed to load, so the rest screen can leave the space out entirely.
 */
export function useRestDemo(meta: SessionExerciseMeta | null) {
  const media = useExerciseMedia(meta?.exerciseId, {
    imageUrl: meta?.imageUrl,
    howToVideoUrl: meta?.howToVideoUrl
  });
  const vimeoStill = useVimeoThumbnail(media.imageUrl ? null : media.howToVideoUrl, Boolean(meta));
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const onFail = useCallback((url: string) => setFailedUrl(url), []);
  const demo = meta ? restDemo(media, vimeoStill) : null;
  return { media, demo: demo && demo.url !== failedUrl ? demo : null, onFail };
}
