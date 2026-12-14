import { forceTokenRefresh, getIdToken } from './auth';
import type { AdminExercise } from '../types';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080';

/** Uploads go through Cloud Run, which refuses requests over 32 MiB. Matches the server cap. */
const MAX_FILE_SIZE_BYTES = 30 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['mp4', 'webm', 'mov', 'm4v'];

function videoTooLargeMessage(bytes: number) {
  // Rounded up, so a file just over the cap never reads as "30 MB".
  const size = Math.ceil(bytes / (1024 * 1024));
  return `This video is ${size} MB. Videos must be 30 MB or smaller. Try compressing it (for example, export at 720p) or paste a YouTube or Vimeo link instead.`;
}

export function validateExerciseVideoFile(file: File) {
  const ext = file.name.split('.').pop()?.toLowerCase();
  const hasVideoMime = file.type.startsWith('video/');
  const hasAllowedExt = ext != null && ALLOWED_EXTENSIONS.includes(ext);
  if (!hasVideoMime && !hasAllowedExt) {
    throw new Error('Please choose a video file.');
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new Error(videoTooLargeMessage(file.size));
  }
}

async function postFile(path: string, field: string, file: File, token: string): Promise<Response> {
  const formData = new FormData();
  formData.append(field, file, file.name);

  return fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`
    },
    body: formData
  });
}

/** Sends one file to an admin exercise endpoint and returns the updated exercise. */
export async function uploadExerciseFile(path: string, field: string, file: File, tooLargeMessage?: string) {
  const token = await getIdToken();
  if (!token) {
    throw new Error('Sign in again to upload files.');
  }

  let response = await postFile(path, field, file, token);

  if (response.status === 401) {
    const freshToken = await forceTokenRefresh();
    if (freshToken && freshToken !== token) {
      response = await postFile(path, field, file, freshToken);
    }
  }

  if (!response.ok) {
    // Cloud Run answers an oversized request itself, with an HTML page.
    if (response.status === 413 && tooLargeMessage) throw new Error(tooLargeMessage);
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error ?? payload?.message ?? `Upload failed (error ${response.status}). Please try again.`);
  }

  return (await response.json()) as AdminExercise;
}

export async function uploadExerciseHowToVideo(exerciseId: string, file: File) {
  validateExerciseVideoFile(file);
  const path = `/api/admin/exercises/${exerciseId}/how-to-video`;
  return uploadExerciseFile(path, 'video', file, videoTooLargeMessage(file.size));
}
