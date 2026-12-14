import type { AdminExercise } from '../types';
import { api } from './api';
import { uploadExerciseFile } from './exerciseVideoStorage';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export function validateExerciseImageFile(file: File) {
  // Some browsers leave the type of a HEIC photo empty.
  const ok = file.type ? IMAGE_TYPES.includes(file.type) : /\.(jpe?g|png|webp|hei[cf])$/i.test(file.name);
  if (!ok) throw new Error('Please choose a JPG, PNG or WebP photo.');
  if (file.size > MAX_IMAGE_BYTES) throw new Error('Each photo must be 10 MB or smaller.');
}

export async function uploadExerciseImage(exerciseId: string, file: File) {
  validateExerciseImageFile(file);
  return uploadExerciseFile(`/api/admin/exercises/${exerciseId}/image`, 'image', file);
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
