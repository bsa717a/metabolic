import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth/requireAuth.js';
import { requireRole } from '../auth/requireRole.js';
import { prisma } from '../db/prisma.js';
import { serializeAdminExercise } from '../services/adminService.js';
import {
  deleteExerciseImages,
  exerciseImageType,
  MAX_EXERCISE_IMAGE_BYTES,
  uploadExerciseImage
} from '../services/exerciseImageStorageService.js';
import { deleteExerciseHowToVideos } from '../services/exerciseVideoStorageService.js';
import { parseVideoLink } from '../utils/videoLink.js';

const videoLinkBody = z.object({ url: z.string().trim().max(500) });

const defaultStorage = {
  uploadImage: uploadExerciseImage,
  deleteImages: deleteExerciseImages,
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
  const exerciseExists = async (id: string) =>
    (await prisma.exercise.findUnique({ where: { id }, select: { id: true } })) != null;

  app.post('/api/admin/exercises/:id/image', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!request.isMultipart()) return reply.code(400).send({ error: 'Photo file is required.' });

    try {
      const upload = await request.file({ limits: { fileSize: MAX_EXERCISE_IMAGE_BYTES } });
      if (!upload || upload.fieldname !== 'image') {
        upload?.file.resume();
        return reply.code(400).send({ error: 'Photo file is required.' });
      }
      if (!exerciseImageType(upload.mimetype, upload.filename)) {
        upload.file.resume();
        return reply.code(400).send({ error: 'Please upload a JPEG, PNG, WebP or HEIC photo.' });
      }
      const buffer = await upload.toBuffer();
      if (!(await exerciseExists(id))) return reply.code(404).send({ error: 'Exercise not found.' });

      const imageUrl = await storage.uploadImage(id, buffer, upload.mimetype, upload.filename);
      return await saveMedia(request, id, { imageUrl }, () => storage.deleteImages(id, imageUrl));
    } catch (error) {
      if ((error as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.code(400).send({ error: 'Each photo must be 10 MB or smaller.' });
      }
      request.log.error({ err: error }, 'Failed to upload exercise photo');
      return reply.code(400).send({ error: error instanceof Error ? error.message : 'Unable to upload exercise photo' });
    }
  });

  app.delete('/api/admin/exercises/:id/image', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await exerciseExists(id))) return reply.code(404).send({ error: 'Exercise not found.' });
    return saveMedia(request, id, { imageUrl: null }, () => storage.deleteImages(id));
  });

  app.delete('/api/admin/exercises/:id/how-to-video', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!(await exerciseExists(id))) return reply.code(404).send({ error: 'Exercise not found.' });
    return saveMedia(request, id, { howToVideoUrl: null }, () => storage.deleteVideos(id));
  });

  app.put('/api/admin/exercises/:id/how-to-video-link', { preHandler: adminOnly }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = videoLinkBody.safeParse(request.body);
    if (!parsed.success || !parseVideoLink(parsed.data.url)) {
      return reply.code(400).send({ error: 'Paste a YouTube or Vimeo link that starts with https://.' });
    }
    if (!(await exerciseExists(id))) return reply.code(404).send({ error: 'Exercise not found.' });
    // The link replaces any uploaded video.
    return saveMedia(request, id, { howToVideoUrl: parsed.data.url }, () => storage.deleteVideos(id));
  });
}

export async function exerciseMediaAdminRoutes(app: FastifyInstance) {
  registerExerciseMediaAdminRoutes(app);
}
