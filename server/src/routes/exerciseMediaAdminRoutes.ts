import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth/requireAuth.js';
import { requireRole } from '../auth/requireRole.js';
import { prisma } from '../db/prisma.js';
import { serializeAdminExercise, updateAdminExercise } from '../services/adminService.js';
import {
  deleteExerciseImages,
  deleteExercisePosters,
  exerciseImageError,
  exerciseImageSizeError,
  exerciseImageType,
  IMAGE_TYPE_ERROR,
  MAX_EXERCISE_IMAGE_BYTES,
  uploadExerciseImage
} from '../services/exerciseImageStorageService.js';
import {
  deleteExerciseHowToVideos,
  MAX_EXERCISE_VIDEO_BYTES,
  uploadExerciseHowToVideo,
  VIDEO_TOO_LARGE_ERROR
} from '../services/exerciseVideoStorageService.js';
import { isPosterUrl } from '../utils/exerciseImageUrl.js';
import { parseVideoLink } from '../utils/videoLink.js';

const videoLinkBody = z.object({ url: z.string().trim().max(500) });

const defaultStorage = {
  uploadImage: uploadExerciseImage,
  deleteImages: deleteExerciseImages,
  deletePosters: deleteExercisePosters,
  uploadVideo: uploadExerciseHowToVideo,
  deleteVideos: deleteExerciseHowToVideos
};

/** Saves the media first, then tidies Storage. Leftover files never fail the request. */
async function saveMedia(
  request: FastifyRequest,
  id: string,
  data: { imageUrl?: string | null; howToVideoUrl?: string | null },
  cleanUp: () => Promise<void>
) {
  const exercise = await prisma.exercise.update({ where: { id }, data });
  try {
    await cleanUp();
  } catch (error) {
    request.log.warn({ err: error, exerciseId: id }, 'Failed to remove old exercise media');
  }
  return serializeAdminExercise(exercise);
}

export function registerExerciseMediaAdminRoutes(
  app: FastifyInstance,
  authenticate: preHandlerHookHandler = requireAuth,
  storage: typeof defaultStorage = defaultStorage
) {
  const adminOnly = [authenticate, requireRole(['SUPER_ADMIN', 'ADMIN'])];
  const findExercise = (id: string) => prisma.exercise.findUnique({ where: { id } });

  /** Saves a new video value. A poster shows the old video, so it goes too. Admin images stay. */
  async function saveVideo(request: FastifyRequest, id: string, howToVideoUrl: string | null) {
    const exercise = await findExercise(id);
    if (!exercise) return null;
    const hasPoster = isPosterUrl(exercise.imageUrl);
    return saveMedia(request, id, { howToVideoUrl, ...(hasPoster && { imageUrl: null }) }, async () => {
      await storage.deleteVideos(id);
      if (hasPoster) await storage.deletePosters(id);
    });
  }

  /**
   * A GIF or other image an admin chose always replaces the current one. With `?poster=1` the file is a
   * still the app took from the uploaded video: it only fills an empty slot or replaces an older poster.
   */
  app.post('/api/admin/exercises/:id/image', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const poster = (request.query as { poster?: string }).poster === '1';
    if (!request.isMultipart()) return reply.code(400).send({ error: 'Image file is required.' });

    let contentType: string | undefined;
    try {
      const upload = await request.file({ limits: { fileSize: MAX_EXERCISE_IMAGE_BYTES } });
      if (!upload || upload.fieldname !== 'image') {
        upload?.file.resume();
        return reply.code(400).send({ error: 'Image file is required.' });
      }
      contentType = exerciseImageType(upload.mimetype, upload.filename)?.contentType;
      if (!contentType || (poster && contentType !== 'image/jpeg')) {
        upload.file.resume();
        return reply.code(400).send({ error: poster ? 'A video poster must be a JPEG.' : IMAGE_TYPE_ERROR });
      }
      const buffer = await upload.toBuffer();
      const invalid = exerciseImageError(buffer, upload.mimetype, upload.filename);
      if (invalid) return reply.code(400).send({ error: invalid });

      const exercise = await findExercise(id);
      if (!exercise) return reply.code(404).send({ error: 'Exercise not found.' });

      if (!poster) {
        const imageUrl = await storage.uploadImage(id, buffer, upload.mimetype, upload.filename);
        return await saveMedia(request, id, { imageUrl }, () => storage.deleteImages(id, imageUrl));
      }

      const { imageUrl: currentImageUrl, howToVideoUrl } = exercise;
      const hasUploadedVideo = howToVideoUrl != null && !parseVideoLink(howToVideoUrl);
      if (!hasUploadedVideo || (currentImageUrl && !isPosterUrl(currentImageUrl))) {
        return serializeAdminExercise(exercise);
      }
      const posterUrl = await storage.uploadImage(id, buffer, upload.mimetype, upload.filename, { poster: true });
      // Only if nobody changed the media while the poster was uploading.
      await prisma.exercise.updateMany({
        where: { id, imageUrl: currentImageUrl, howToVideoUrl },
        data: { imageUrl: posterUrl }
      });
      const saved = await prisma.exercise.findUniqueOrThrow({ where: { id } });
      try {
        await storage.deletePosters(id, saved.imageUrl);
      } catch (error) {
        request.log.warn({ err: error, exerciseId: id }, 'Failed to remove old exercise posters');
      }
      return serializeAdminExercise(saved);
    } catch (error) {
      if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(400).send({ error: exerciseImageSizeError(contentType) });
      }
      request.log.error({ err: error }, 'Failed to upload exercise image');
      return reply.code(400).send({ error: error instanceof Error ? error.message : 'Unable to upload exercise image' });
    }
  });

  app.delete('/api/admin/exercises/:id/image', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await findExercise(id))) return reply.code(404).send({ error: 'Exercise not found.' });
    return saveMedia(request, id, { imageUrl: null }, () => storage.deleteImages(id));
  });

  app.post('/api/admin/exercises/:id/how-to-video', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };

    try {
      if (!(await findExercise(id))) return reply.code(404).send({ error: 'Exercise not found.' });
      const upload = await request.file({ limits: { fileSize: MAX_EXERCISE_VIDEO_BYTES } });
      if (!upload) return reply.code(400).send({ error: 'Video file is required.' });

      const buffer = await upload.toBuffer();
      const howToVideoUrl = await storage.uploadVideo(id, buffer, upload.mimetype, upload.filename);
      return serializeAdminExercise(await updateAdminExercise(id, { howToVideoUrl }));
    } catch (error) {
      if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(400).send({ error: VIDEO_TOO_LARGE_ERROR });
      }
      request.log.error({ err: error }, 'Failed to upload exercise video');
      return reply.code(400).send({ error: error instanceof Error ? error.message : 'Unable to upload exercise video' });
    }
  });

  app.delete('/api/admin/exercises/:id/how-to-video', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };
    return (await saveVideo(request, id, null)) ?? reply.code(404).send({ error: 'Exercise not found.' });
  });

  app.put('/api/admin/exercises/:id/how-to-video-link', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = videoLinkBody.safeParse(request.body);
    if (!parsed.success || !parseVideoLink(parsed.data.url)) {
      return reply.code(400).send({ error: 'Paste a YouTube or Vimeo link that starts with https://.' });
    }
    // The link replaces any uploaded video.
    return (await saveVideo(request, id, parsed.data.url)) ?? reply.code(404).send({ error: 'Exercise not found.' });
  });
}

export async function exerciseMediaAdminRoutes(app: FastifyInstance) {
  registerExerciseMediaAdminRoutes(app);
}
