/**
 * Makes a thumbnail for every exercise that has an uploaded how-to video but no image.
 * Dry-run by default; pass --apply to write.
 *
 *   cd server && npx tsx --env-file=.env scripts/backfill-exercise-video-posters.ts
 *   cd server && npx tsx --env-file=.env scripts/backfill-exercise-video-posters.ts --apply
 *
 * Needs ffmpeg on the PATH, and the Firebase and database settings from .env.
 *
 * For each exercise it downloads the video from Storage, takes the frame at 1 second (or the first
 * frame of a shorter video), stores it as exercise-images/{id}/poster-<uuid>.jpg and sets imageUrl.
 * It skips YouTube and Vimeo links and never replaces an image. Safe to run again.
 *
 * Why a script: the app takes this still itself when an admin uploads a video, from the file on their
 * device. It cannot do that for videos already in Storage, because a browser refuses to read frames
 * from another site's video unless the bucket sends CORS headers. Until this runs, the app shows the
 * paused video itself as the thumbnail, which looks right but loads slower.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { getFirebaseAdmin } from '../src/auth/firebaseAdmin.js';
import { getFirebaseStorageBucket } from '../src/config/firebaseStorage.js';
import { prisma } from '../src/db/prisma.js';
import { deleteExercisePosters, uploadExerciseImage } from '../src/services/exerciseImageStorageService.js';

const run = promisify(execFile);
const apply = process.argv.includes('--apply');

/** Where an uploaded video sits in our bucket, or null for links and anything stored elsewhere. */
function storedVideoPath(url: string) {
  const prefix = `https://firebasestorage.googleapis.com/v0/b/${getFirebaseStorageBucket()}/o/`;
  if (!url.startsWith(prefix)) return null;
  const path = decodeURIComponent(new URL(url).pathname.split('/o/')[1] ?? '');
  return path.startsWith('exercise-videos/') ? path : null;
}

async function takeFrame(video: string, output: string) {
  for (const second of ['1', '0']) {
    try {
      await run('ffmpeg', [
        '-y', '-loglevel', 'error', '-ss', second, '-i', video,
        '-frames:v', '1', '-vf', "scale='min(640,iw)':-2", '-q:v', '3', output
      ]);
      // Seeking past the end of a short video succeeds without writing a file.
      const frame = await readFile(output);
      if (frame.length) return frame;
    } catch (error) {
      if (second === '0') throw error;
    }
  }
  throw new Error('ffmpeg found no frame.');
}

async function addPoster(id: string, howToVideoUrl: string, path: string) {
  const dir = await mkdtemp(join(tmpdir(), 'exercise-poster-'));
  try {
    const video = join(dir, 'video');
    await getFirebaseAdmin().storage().bucket(getFirebaseStorageBucket()).file(path).download({ destination: video });
    const frame = await takeFrame(video, join(dir, 'poster.jpg'));
    const imageUrl = await uploadExerciseImage(id, frame, 'image/jpeg', 'poster.jpg', { poster: true });
    // Only if no admin changed the media meanwhile.
    const { count } = await prisma.exercise.updateMany({ where: { id, imageUrl: null, howToVideoUrl }, data: { imageUrl } });
    if (count) return true;
    const current = await prisma.exercise.findUnique({ where: { id }, select: { imageUrl: true } });
    await deleteExercisePosters(id, current?.imageUrl);
    return false;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function main() {
  const exercises = await prisma.exercise.findMany({
    where: { imageUrl: null, howToVideoUrl: { not: null } },
    select: { id: true, name: true, howToVideoUrl: true },
    orderBy: { name: 'asc' }
  });
  const todo = exercises.flatMap(({ id, name, howToVideoUrl }) => {
    const path = storedVideoPath(howToVideoUrl!);
    return path ? [{ id, name, howToVideoUrl: howToVideoUrl!, path }] : [];
  });

  console.log(`${todo.length} exercises have an uploaded video and no image.`);
  for (const { name, path } of todo) console.log(`${name}: ${path}`);
  if (!apply) {
    console.log('\nDry run only. Re-run with --apply to write changes.');
    return;
  }

  let added = 0;
  let failed = 0;
  for (const { id, name, howToVideoUrl, path } of todo) {
    try {
      if (await addPoster(id, howToVideoUrl, path)) added += 1;
      else console.log(`${name}: skipped, its media changed while this ran.`);
    } catch (error) {
      failed += 1;
      console.error(`${name}: failed.`, error instanceof Error ? error.message : error);
    }
  }
  console.log(`\nAdded ${added} posters, ${failed} failed.`);
  if (failed) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
