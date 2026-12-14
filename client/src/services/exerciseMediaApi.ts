import type { AdminExercise } from '../types';
import { isPosterUrl } from '../utils/exerciseImageUrl';
import { captureVideoPoster } from '../utils/videoPoster';
import { api } from './api';
import { uploadExerciseFile, uploadExerciseHowToVideo, validateExerciseVideoFile } from './exerciseVideoStorage';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_GIF_BYTES = 25 * 1024 * 1024;
const IMAGE_TYPES = ['image/gif', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export function isGifFile(file: File) {
  return file.type ? file.type === 'image/gif' : /\.gif$/i.test(file.name);
}

function imageTooLargeMessage(file: File) {
  return isGifFile(file) ? 'Each GIF must be 25 MB or smaller.' : 'Each image must be 10 MB or smaller.';
}

export function validateExerciseImageFile(file: File) {
  // Some browsers leave the type of a HEIC photo empty.
  const ok = file.type ? IMAGE_TYPES.includes(file.type) : /\.(gif|jpe?g|png|webp|hei[cf])$/i.test(file.name);
  if (!ok) throw new Error('Please choose a GIF, JPG, PNG, WebP or HEIC file.');
  if (file.size > (isGifFile(file) ? MAX_GIF_BYTES : MAX_IMAGE_BYTES)) throw new Error(imageTooLargeMessage(file));
}

/** A GIF or a still. Either replaces the current image, and is stored exactly as picked. */
export async function uploadExerciseImage(exerciseId: string, file: File) {
  validateExerciseImageFile(file);
  return uploadExerciseFile(`/api/admin/exercises/${exerciseId}/image`, 'image', file, imageTooLargeMessage(file));
}

/** Uploads a video, then a still from it as the thumbnail. The still is a bonus: failing to get one is fine. */
export async function uploadExerciseVideo(exerciseId: string, file: File) {
  validateExerciseVideoFile(file);
  const capture = captureVideoPoster(file);
  const exercise = await uploadExerciseHowToVideo(exerciseId, file);
  if (exercise.imageUrl && !isPosterUrl(exercise.imageUrl)) return exercise;
  try {
    const poster = await capture;
    if (!poster) return exercise;
    return await uploadExerciseFile(`/api/admin/exercises/${exerciseId}/image?poster=1`, 'image', poster);
  } catch {
    return exercise;
  }
}

export function removeExerciseImage(exerciseId: string) {
  return api<AdminExercise>(`/api/admin/exercises/${exerciseId}/image`, { method: 'DELETE' });
}

export function removeExerciseVideo(exerciseId: string) {
  return api<AdminExercise>(`/api/admin/exercises/${exerciseId}/how-to-video`, { method: 'DELETE' });
}

export function saveExerciseVideoLink(exerciseId: string, url: string) {
  return api<AdminExercise>(`/api/admin/exercises/${exerciseId}/how-to-video-link`, {
    method: 'PUT',
    body: JSON.stringify({ url })
  });
}
