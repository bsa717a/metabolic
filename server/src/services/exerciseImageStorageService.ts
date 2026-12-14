import { randomUUID } from 'node:crypto';
import { getFirebaseAdmin } from '../auth/firebaseAdmin.js';
import { env } from '../config/env.js';
import { getFirebaseStorageBucket } from '../config/firebaseStorage.js';

export const MAX_EXERCISE_IMAGE_BYTES = 10 * 1024 * 1024;

const CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif'
};

/** Stored extension and content type, or null when the file is not a photo type we accept. */
export function exerciseImageType(mimeType: string, fileName: string) {
  const mime = mimeType.toLowerCase();
  const fromMime = Object.keys(CONTENT_TYPES).find((ext) => CONTENT_TYPES[ext] === mime);
  if (fromMime) return { ext: fromMime, contentType: mime };
  // Some browsers do not know HEIC and send it without a real type. Trust the name only then.
  if (mime && mime !== 'application/octet-stream') return null;
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return Object.hasOwn(CONTENT_TYPES, ext) ? { ext, contentType: CONTENT_TYPES[ext] } : null;
}

/** Removes an exercise's stored photos, except the one now in use. */
export async function deleteExerciseImages(exerciseId: string, keepUrl?: string) {
  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) return;

  const bucket = getFirebaseAdmin().storage().bucket(getFirebaseStorageBucket());
  const [files] = await bucket.getFiles({ prefix: `exercise-images/${exerciseId}/` });
  await Promise.all(
    files
      .filter((file) => !keepUrl?.includes(`/o/${encodeURIComponent(file.name)}?`))
      .map((file) => file.delete({ ignoreNotFound: true }))
  );
}

export async function uploadExerciseImage(
  exerciseId: string,
  buffer: Buffer,
  mimeType: string,
  fileName: string
) {
  if (buffer.length > MAX_EXERCISE_IMAGE_BYTES) {
    throw new Error('Each photo must be 10 MB or smaller.');
  }
  const type = exerciseImageType(mimeType, fileName);
  if (!type) {
    throw new Error('Please upload a JPEG, PNG, WebP or HEIC photo.');
  }
  if (!env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    throw new Error('Photo uploads are not configured on the server. Add FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY.');
  }

  // A new name each time, so the current photo keeps working until the exercise points at this one.
  const objectPath = `exercise-images/${exerciseId}/${randomUUID()}.${type.ext}`;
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
