/** Path of the stored file inside a Storage download link, or the plain path of any other link. */
function imagePath(url?: string | null) {
  try {
    return decodeURIComponent(new URL(url ?? '').pathname);
  } catch {
    return '';
  }
}

/**
 * True for a still the app took from an uploaded video, false for anything an admin chose.
 * Keep in step with the other copy: client/src/utils/exerciseImageUrl.ts and server/src/utils/exerciseImageUrl.ts.
 */
export function isPosterUrl(url?: string | null) {
  return /\/exercise-images\/[^/]+\/poster-[^/]+\.jpg$/.test(imagePath(url));
}

/** The server names every stored GIF `.gif`. */
export function isGifUrl(url?: string | null) {
  return /\.gif$/i.test(imagePath(url));
}
