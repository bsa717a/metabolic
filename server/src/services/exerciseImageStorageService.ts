import { randomUUID } from 'node:crypto';
import { getFirebaseAdmin } from '../auth/firebaseAdmin.js';
import { env } from '../config/env.js';
import { getFirebaseStorageBucket } from '../config/firebaseStorage.js';

const MAX_STILL_BYTES = 10 * 1024 * 1024;
/** Demo GIFs are heavy. Cloud Run refuses requests over 32 MB. */
export const MAX_EXERCISE_IMAGE_BYTES = 25 * 1024 * 1024;

export const IMAGE_TYPE_ERROR = 'Please upload a GIF, JPEG, PNG, WebP or HEIC file.';

const CONTENT_TYPES: Record<string, string> = {
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif'
};

/** Stored extension and content type, or null when the file is not an image type we accept. */
export function exerciseImageType(mimeType: string, fileName: string) {
  const mime = mimeType.toLowerCase();
  const fromMime = Object.keys(CONTENT_TYPES).find((ext) => CONTENT_TYPES[ext] === mime);
  if (fromMime) return { ext: fromMime, contentType: mime };
  // Some browsers do not know HEIC and send it without a real type. Trust the name only then.
  if (mime && mime !== 'application/octet-stream') return null;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return Object.hasOwn(CONTENT_TYPES, ext) ? { ext, contentType: CONTENT_TYPES[ext] } : null;
}

const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1']);

/** The type the file's first bytes say it is, whatever it is named. */
function contentTypeFromBytes(buffer: Buffer) {
  const text = (start: number, end: number) => buffer.toString('latin1', start, end);
  if (text(0, 6) === 'GIF87a' || text(0, 6) === 'GIF89a') return 'image/gif';
  if (text(0, 3) === '\xff\xd8\xff') return 'image/jpeg';
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'image/webp';
  if (text(4, 8) === 'ftyp' && HEIF_BRANDS.has(text(8, 12))) return 'image/heic';
  return null;
}

export function exerciseImageSizeError(contentType?: string) {
  return contentType === 'image/gif' ? 'Each GIF must be 25 MB or smaller.' : 'Each image must be 10 MB or smaller.';
}

/** Why the file cannot be stored, or null when it is fine. */
export function exerciseImageError(buffer: Buffer, mimeType: string, fileName: string) {
  const type = exerciseImageType(mimeType, fileName);
  if (!type) return IMAGE_TYPE_ERROR;
  const maxBytes = type.contentType === 'image/gif' ? MAX_EXERCISE_IMAGE_BYTES : MAX_STILL_BYTES;
  if (buffer.length > maxBytes) return exerciseImageSizeError(type.contentType);
  // HEIC and HEIF share one container, and phones mix the two names.
  const claimed = type.contentType === 'image/heif' ? 'image/heic' : type.contentType;
  if (contentTypeFromBytes(buffer) !== claimed) {
    return `This file is not a real ${type.ext.toUpperCase()}. ${IMAGE_TYPE_ERROR}`;
  }
  return null;
}

async function deleteFiles(prefix: string, keepUrl?: string | null) {
  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) return;

  const bucket = getFirebaseAdmin().storage().bucket(getFirebaseStorageBucket());
  const [files] = await bucket.getFiles({ prefix });
  await Promise.all(
    files
      .filter((file) => !keepUrl?.includes(`/o/${encodeURIComponent(file.name)}?`))
      .map((file) => file.delete({ ignoreNotFound: true }))
  );
}

/** Removes everything stored in an exercise's image folder, except the file now in use. */
export async function deleteExerciseImages(exerciseId: string, keepUrl?: string | null) {
  await deleteFiles(`exercise-images/${exerciseId}/`, keepUrl);
}

/** Removes stored video posters only, so it can never touch an image an admin chose. */
export async function deleteExercisePosters(exerciseId: string, keepUrl?: string | null) {
  await deleteFiles(`exercise-images/${exerciseId}/poster-`, keepUrl);
}

/** Stores the bytes exactly as sent, so a GIF keeps its animation. */
export async function uploadExerciseImage(
  exerciseId: string,
  buffer: Buffer,
  mimeType: string,
  fileName: string,
  { poster = false } = {}
) {
  const error = exerciseImageError(buffer, mimeType, fileName);
  const type = exerciseImageType(mimeType, fileName);
  if (error || !type) throw new Error(error ?? IMAGE_TYPE_ERROR);
  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    throw new Error('Image uploads are not configured on the server. Add FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY.');
  }

  // A new name each time, so the current image keeps working until the exercise points at this one.
  // isPosterUrl() tells posters from admin images by this name.
  const objectPath = `exercise-images/${exerciseId}/${poster ? 'poster-' : ''}${randomUUID()}.${type.ext}`;
  const token = randomUUID();
  const bucket = getFirebaseAdmin().storage().bucket(getFirebaseStorageBucket());

  await bucket.file(objectPath).save(buffer, {
    metadata: {
      contentType: type.contentType,
      metadata: {
        firebaseStorageDownloadTokens: token
      }
    }
  });

  return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;
}
