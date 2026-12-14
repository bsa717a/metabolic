import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { User } from '@prisma/client';
import Fastify from 'fastify';
import { prisma } from '../db/prisma.js';

process.env.DATABASE_URL ??= 'postgresql://metabolic:metabolic_password@localhost:5433/metabolic';

let registerExerciseHistoryRoutes: typeof import('./exerciseHistoryRoutes.js').registerExerciseHistoryRoutes;
let markDone: typeof import('../services/exerciseService.js').markDone;

function appFor(actor?: User) {
  const app = Fastify();
  if (actor) {
    registerExerciseHistoryRoutes(app, async (request) => {
      request.appUser = actor;
    });
  } else {
    registerExerciseHistoryRoutes(app);
  }
  return app;
}

describe('exercise history API', () => {
  const suffix = randomUUID();
  const users: User[] = [];
  const exerciseIds: string[] = [];
  let latestId: string;
  let dbReady = false;

  async function lift(
    user: User,
    programId: string,
    exerciseId: string,
    date: string,
    log?: { weight?: number; reps?: number }
  ) {
    const scheduled = await prisma.scheduledExercise.create({
      data: { userId: user.id, programId, exerciseId, scheduledDate: new Date(date), sets: 3 }
    });
    if (log) await markDone(user.id, scheduled.id, { actualWeight: log.weight, actualReps: log.reps, actualSets: 3 });
    return scheduled.id;
  }

  before(async () => {
    ({ registerExerciseHistoryRoutes } = await import('./exerciseHistoryRoutes.js'));
    ({ markDone } = await import('../services/exerciseService.js'));
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbReady = true;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("Can't reach database server")) throw error;
      return;
    }
    const programIds: string[] = [];
    for (const name of ['owner', 'stranger']) {
      const user = await prisma.user.create({
        data: { email: `${name}-${suffix}@test.local`, firebaseUid: `${name}-${suffix}`, firstName: name, lastName: 'Lift', role: 'USER' }
      });
      users.push(user);
      const program = await prisma.program.create({
        data: { userId: user.id, name: 'Lift test', status: 'ACTIVE', startDate: new Date('2026-09-01') }
      });
      programIds.push(program.id);
    }
    for (const name of ['Bench', 'Plank']) {
      exerciseIds.push((await prisma.exercise.create({ data: { name: `${name} ${suffix}` } })).id);
    }
    const [bench, plank] = exerciseIds;
    await lift(users[0], programIds[0], bench, '2026-11-23', { weight: 145, reps: 3 });
    await lift(users[0], programIds[0], bench, '2026-11-30', { weight: 145, reps: 5 });
    latestId = await lift(users[0], programIds[0], bench, '2026-12-07', { weight: 137.5, reps: 8 });
    await lift(users[0], programIds[0], bench, '2026-12-08', {}); // done without a weight
    await lift(users[0], programIds[0], bench, '2026-12-14', { weight: 140, reps: 8 }); // the session day itself
    await lift(users[0], programIds[0], bench, '2026-12-21'); // still planned
    await lift(users[0], programIds[0], plank, '2026-12-07', {});
    await lift(users[1], programIds[1], bench, '2026-12-10', { weight: 300, reps: 1 });
  });

  after(async () => {
    for (const user of users) await prisma.user.delete({ where: { id: user.id } });
    if (exerciseIds.length) await prisma.exercise.deleteMany({ where: { id: { in: exerciseIds } } });
    await prisma.$disconnect();
  });

  it('requires authentication', async (t) => {
    const app = appFor();
    t.after(() => app.close());
    for (const url of ['/api/exercise-history/last?exerciseIds=a&before=2026-12-14', '/api/exercise-history/a']) {
      assert.equal((await app.inject(url)).statusCode, 401);
    }
  });

  it('rejects bad params before touching the database', async (t) => {
    const app = appFor({ id: 'tester', role: 'USER' } as User);
    t.after(() => app.close());
    const tooMany = Array.from({ length: 51 }, (_, i) => `e${i}`).join(',');
    for (const url of [
      '/api/exercise-history/last',
      '/api/exercise-history/last?exerciseIds=a',
      '/api/exercise-history/last?exerciseIds=,&before=2026-12-14',
      '/api/exercise-history/last?exerciseIds=a&before=2026-02-30',
      `/api/exercise-history/last?exerciseIds=${tooMany}&before=2026-12-14`,
      '/api/exercise-history/a?limit=0',
      '/api/exercise-history/a?limit=51',
      '/api/exercise-history/a?limit=x'
    ]) {
      assert.equal((await app.inject(url)).statusCode, 400, url);
    }
  });

  it('returns the last weight before the day, per exercise, for this user only', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(users[0]);
    t.after(() => app.close());
    const response = await app.inject(
      `/api/exercise-history/last?exerciseIds=${exerciseIds.join(',')}&before=2026-12-14`
    );
    assert.deepEqual(response.json(), [
      { exerciseId: exerciseIds[0], date: '2026-12-07', weight: 137.5, reps: 8, sets: 3 }
    ]);
  });

  it('returns the best lift and newest sessions for this user only', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(users[0]);
    t.after(() => app.close());
    const response = await app.inject(`/api/exercise-history/${exerciseIds[0]}?limit=3`);
    assert.deepEqual(response.json(), {
      best: { weight: 145, reps: 5, date: '2026-11-30' },
      sessions: [
        { date: '2026-12-14', weight: 140, reps: 8, sets: 3 },
        { date: '2026-12-07', weight: 137.5, reps: 8, sets: 3 },
        { date: '2026-11-30', weight: 145, reps: 5, sets: 3 }
      ]
    });
  });

  it('keeps the logged weight when the exercise is marked done again without one', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    await markDone(users[0].id, latestId);
    await markDone(users[0].id, latestId, { actualWeight: null, actualReps: null });
    const log = await prisma.exerciseLog.findUniqueOrThrow({ where: { scheduledExerciseId: latestId } });
    assert.equal(Number(log.actualWeight), 137.5);
    assert.equal(log.actualReps, 8);
  });
});
