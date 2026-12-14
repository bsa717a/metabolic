import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { requireAuth } from '../auth/requireAuth.js';
import { getExerciseHistory, getLastExerciseLifts } from '../services/exerciseHistoryService.js';

const MAX_EXERCISE_IDS = 50;
const MAX_SESSIONS = 50;

const lastQuerySchema = z.object({
  exerciseIds: z
    .string()
    .transform((value) => [...new Set(value.split(',').map((id) => id.trim()).filter(Boolean))])
    .pipe(z.array(z.string()).min(1).max(MAX_EXERCISE_IDS)),
  before: z.iso.date()
});

const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_SESSIONS).default(10)
});

export function registerExerciseHistoryRoutes(
  app: FastifyInstance,
  authenticate: preHandlerHookHandler = requireAuth
) {
  app.get('/api/exercise-history/last', { preHandler: authenticate }, async (request, reply) => {
    const parsed = lastQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }
    return getLastExerciseLifts(request.appUser!.id, parsed.data.exerciseIds, parsed.data.before);
  });

  app.get('/api/exercise-history/:exerciseId', { preHandler: authenticate }, async (request, reply) => {
    const parsed = historyQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid request' });
    }
    const { exerciseId } = request.params as { exerciseId: string };
    return getExerciseHistory(request.appUser!.id, exerciseId, parsed.data.limit);
  });
}

export async function exerciseHistoryRoutes(app: FastifyInstance) {
  registerExerciseHistoryRoutes(app);
}
