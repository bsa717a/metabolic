import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { parseDateParam, toDateKey } from '../utils/dates.js';

/** Only the reads this service needs, so tests can pass a stub. */
type HistoryDb = { scheduledExercise: Pick<PrismaClient['scheduledExercise'], 'findMany' | 'findFirst'> };

export type ExerciseLift = {
  date: string;
  weight: number;
  reps: number | null;
  sets: number | null;
};

const liftSelect = {
  exerciseId: true,
  scheduledDate: true,
  log: { select: { actualWeight: true, actualReps: true, actualSets: true } }
} satisfies Prisma.ScheduledExerciseSelect;

type LiftRow = Prisma.ScheduledExerciseGetPayload<{ select: typeof liftSelect }>;

/** Completed logs with a weight. Scoped to the user on both the scheduled row and its log. */
function weightedLogsWhere(userId: string) {
  return {
    userId,
    log: { is: { userId, completed: true, actualWeight: { not: null } } }
  } satisfies Prisma.ScheduledExerciseWhereInput;
}

function toLift(row: LiftRow): ExerciseLift {
  return {
    date: toDateKey(row.scheduledDate),
    weight: Number(row.log!.actualWeight),
    reps: row.log!.actualReps,
    sets: row.log!.actualSets
  };
}

/** Most recent logged weight per exercise, strictly before `before` (YYYY-MM-DD). */
export async function getLastExerciseLifts(
  userId: string,
  exerciseIds: string[],
  before: string,
  db: HistoryDb = prisma
) {
  const rows = await db.scheduledExercise.findMany({
    where: {
      ...weightedLogsWhere(userId),
      exerciseId: { in: exerciseIds },
      scheduledDate: { lt: parseDateParam(before) }
    },
    // `distinct` keeps the first row per exercise in this order.
    orderBy: [{ scheduledDate: 'desc' }, { log: { completedAt: 'desc' } }],
    distinct: ['exerciseId'],
    select: liftSelect
  });
  return rows.map((row) => ({ exerciseId: row.exerciseId, ...toLift(row) }));
}

/** Heaviest lift ever (most reps breaks a tie) and the latest sessions, newest first. */
export async function getExerciseHistory(
  userId: string,
  exerciseId: string,
  limit: number,
  db: HistoryDb = prisma
) {
  const where = { ...weightedLogsWhere(userId), exerciseId };
  const [best, sessions] = await Promise.all([
    db.scheduledExercise.findFirst({
      where: { ...where, log: { is: { ...where.log.is, actualWeight: { gt: 0 } } } },
      orderBy: [
        { log: { actualWeight: 'desc' } },
        { log: { actualReps: { sort: 'desc', nulls: 'last' } } },
        { scheduledDate: 'desc' }
      ],
      select: liftSelect
    }),
    db.scheduledExercise.findMany({
      where,
      orderBy: [{ scheduledDate: 'desc' }, { log: { completedAt: 'desc' } }],
      take: limit,
      select: liftSelect
    })
  ]);

  let bestLift = null;
  if (best) {
    const { weight, reps, date } = toLift(best);
    bestLift = { weight, reps, date };
  }
  return { best: bestLift, sessions: sessions.map(toLift) };
}
