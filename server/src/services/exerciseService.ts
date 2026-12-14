import { type Difficulty, ExerciseStatus, ProgramStatus } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { parseDateParam, toDateKey } from '../utils/dates.js';
import { defaultRepsToScheme, normalizeRepScheme } from '../utils/repSchemes.js';
import { normalizeSpeedScheme } from '../utils/speedSchemes.js';
import { ensureDailyLogByUserId, userTodayDate } from './dailyLogService.js';
import { isInExerciseApplyWindow, materializeAction } from './exerciseMaterialize.js';
import { recalculateDailyLogTotals } from './totalsService.js';

export async function getActiveProgram(userId: string) {
  return prisma.program.findFirst({
    where: { userId, status: ProgramStatus.ACTIVE }
  });
}

async function recalculateForDate(userId: string, date: string) {
  const day = parseDateParam(date);
  const log = await prisma.dailyLog.findUnique({
    where: { userId_date: { userId, date: day } }
  });
  if (log) await recalculateDailyLogTotals(log.id);
}

export async function getExercises() {
  return prisma.exercise.findMany({ orderBy: { name: 'asc' } });
}

const completedExerciseStatuses = new Set<ExerciseStatus>(['DONE', 'SKIPPED', 'MISSED']);

export function sortScheduledExercises<T extends { status: ExerciseStatus; sortOrder: number }>(items: T[]) {
  return [...items].sort((a, b) => {
    const aCompleted = completedExerciseStatuses.has(a.status);
    const bCompleted = completedExerciseStatuses.has(b.status);
    if (aCompleted !== bCompleted) return aCompleted ? 1 : -1;
    return a.sortOrder - b.sortOrder;
  });
}

async function nextSortOrder(userId: string, date: string) {
  const maxOrder = await prisma.scheduledExercise.aggregate({
    where: { userId, scheduledDate: parseDateParam(date) },
    _max: { sortOrder: true }
  });
  return (maxOrder._max.sortOrder ?? -1) + 1;
}

export async function getScheduledExercises(userId: string, date: string) {
  const items = await prisma.scheduledExercise.findMany({
    where: { userId, scheduledDate: parseDateParam(date) },
    include: { exercise: true, log: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
  });
  return sortScheduledExercises(items);
}

export async function ensureExercisesForDate(userId: string, date: string) {
  const log = await ensureDailyLogByUserId(userId, date);
  if (!log) return null;
  await materializeAssignedExercisesForDate(userId, date);
  return getScheduledExercises(userId, date);
}

/**
 * Fill a day from the client's saved routine (or resolved default template) when
 * the daily log already existed and exercise seeding never ran. Client and coach
 * both call this, so they read the same plan.
 */
async function materializeAssignedExercisesForDate(userId: string, date: string) {
  const day = parseDateParam(date);
  const log = await prisma.dailyLog.findUnique({
    where: { userId_date: { userId, date: day } },
    select: {
      id: true,
      programId: true,
      exercisesInitializedAt: true,
      exercisesManuallyEdited: true
    }
  });
  if (!log) return;

  const scheduledCount = await prisma.scheduledExercise.count({
    where: { userId, scheduledDate: day }
  });

  const { getRoutineDaysForProgram, applyRoutineToDateIfNeeded } = await import('./exerciseRoutineService.js');
  const routineDays = await getRoutineDaysForProgram(log.programId);
  const program = await prisma.program.findFirst({
    where: { id: log.programId, status: ProgramStatus.ACTIVE },
    select: { id: true, defaultNutritionTemplateId: true, defaultExerciseTemplateId: true }
  });
  if (!program) return;

  const { resolvePlanForDate } = await import('./planResolution.js');
  const resolved = await resolvePlanForDate(program, day);
  const today = await userTodayDate(userId);
  const action = materializeAction({
    initialized: Boolean(log.exercisesInitializedAt),
    manuallyEdited: log.exercisesManuallyEdited,
    scheduledCount,
    hasRoutine: Boolean(routineDays?.length),
    hasResolvedTemplate: Boolean(resolved.exerciseTemplateId),
    inApplyWindow: isInExerciseApplyWindow(day, today)
  });
  if (action === 'skip') return;

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DailyLog" WHERE id = ${log.id} FOR UPDATE`;
    const fresh = await tx.dailyLog.findUnique({
      where: { id: log.id },
      select: { exercisesInitializedAt: true, exercisesManuallyEdited: true }
    });
    if (!fresh || fresh.exercisesInitializedAt || fresh.exercisesManuallyEdited) return;

    const existing = await tx.scheduledExercise.count({
      where: { userId, scheduledDate: day }
    });
    if (existing > 0) return;

    if (action === 'routine' && routineDays?.length) {
      await applyRoutineToDateIfNeeded(tx, program.id, userId, date, routineDays);
      return;
    }

    if (action === 'template' && resolved.exerciseTemplateId) {
      const { applyTemplateExercisesToDate } = await import('./exerciseTemplateApply.js');
      await applyTemplateExercisesToDate(tx, resolved.exerciseTemplateId, program.id, userId, date);
      await tx.dailyLog.update({
        where: { id: log.id },
        data: { exercisesInitializedAt: new Date(), exercisesManuallyEdited: false }
      });
    }
  });
}

const scheduleFields = {
  sets: (value: unknown) => (value === null || value === undefined ? null : Number(value)),
  reps: (value: unknown) => normalizeRepScheme(value),
  speed: (value: unknown) => normalizeSpeedScheme(value),
  durationSeconds: (value: unknown) => (value === null || value === undefined ? null : Number(value)),
  distance: (value: unknown) => (value === null || value === undefined ? null : value),
  weight: (value: unknown) => (value === null || value === undefined ? null : value)
};

export async function createScheduledExercise(
  userId: string,
  date: string,
  data: {
    exerciseId: string;
    sets?: number | null;
    reps?: string | number | null;
    speed?: string | number | null;
    durationSeconds?: number | null;
    distance?: number | null;
    weight?: number | null;
    description?: string | null;
    category?: string | null;
    bodyPart?: string | null;
  }
) {
  const program = await getActiveProgram(userId);
  if (!program) throw new Error('No active program found');

  const catalog = await prisma.exercise.findUniqueOrThrow({ where: { id: data.exerciseId } });

  const catalogUpdates: { description?: string | null; category?: string | null; bodyPart?: string | null } = {};
  if (data.description !== undefined) catalogUpdates.description = data.description?.trim() || null;
  if (data.category !== undefined) catalogUpdates.category = data.category?.trim() || null;
  if (data.bodyPart !== undefined) catalogUpdates.bodyPart = data.bodyPart?.trim() || null;
  if (Object.keys(catalogUpdates).length) {
    await prisma.exercise.update({ where: { id: data.exerciseId }, data: catalogUpdates });
  }

  const scheduled = await prisma.scheduledExercise.create({
    data: {
      programId: program.id,
      userId,
      exerciseId: data.exerciseId,
      scheduledDate: parseDateParam(date),
      sets: data.sets ?? catalog.defaultSets,
      reps: data.reps !== undefined ? normalizeRepScheme(data.reps) : defaultRepsToScheme(catalog.defaultReps),
      speed: data.speed !== undefined ? normalizeSpeedScheme(data.speed) : null,
      durationSeconds: data.durationSeconds ?? catalog.defaultDurationSeconds,
      distance: data.distance ?? catalog.defaultDistance,
      weight: data.weight ?? null,
      status: ExerciseStatus.PLANNED,
      sortOrder: await nextSortOrder(userId, date)
    },
    include: { exercise: true, log: true }
  });

  await recalculateForDate(userId, date);
  const { markExercisesManuallyEdited } = await import('./exerciseRoutineService.js');
  await markExercisesManuallyEdited(userId, date);
  return scheduled;
}

export async function updateScheduledExercise(
  userId: string,
  id: string,
  data: Partial<{
    sets: number | null;
    reps: string | number | null;
    speed: string | number | null;
    durationSeconds: number | null;
    distance: number | null;
    weight: number | null;
    description: string | null;
    category: string | null;
    bodyPart: string | null;
  }>
) {
  const existing = await prisma.scheduledExercise.findFirstOrThrow({ where: { id, userId } });

  const catalogUpdates: { description?: string | null; category?: string | null; bodyPart?: string | null } = {};
  if (data.description !== undefined) catalogUpdates.description = data.description?.trim() || null;
  if (data.category !== undefined) catalogUpdates.category = data.category?.trim() || null;
  if (data.bodyPart !== undefined) catalogUpdates.bodyPart = data.bodyPart?.trim() || null;
  if (Object.keys(catalogUpdates).length) {
    await prisma.exercise.update({ where: { id: existing.exerciseId }, data: catalogUpdates });
  }

  const scheduled = await prisma.scheduledExercise.update({
    where: { id },
    data: {
      ...(data.sets !== undefined ? { sets: scheduleFields.sets(data.sets) } : {}),
      ...(data.reps !== undefined ? { reps: scheduleFields.reps(data.reps) } : {}),
      ...(data.speed !== undefined ? { speed: scheduleFields.speed(data.speed) } : {}),
      ...(data.durationSeconds !== undefined ? { durationSeconds: scheduleFields.durationSeconds(data.durationSeconds) } : {}),
      ...(data.distance !== undefined ? { distance: scheduleFields.distance(data.distance) } : {}),
      ...(data.weight !== undefined ? { weight: scheduleFields.weight(data.weight) } : {})
    },
    include: { exercise: true, log: true }
  });
  await recalculateForDate(userId, toDateKey(existing.scheduledDate));
  return scheduled;
}

export async function deleteScheduledExercise(userId: string, id: string) {
  const existing = await prisma.scheduledExercise.findFirstOrThrow({ where: { id, userId } });
  const date = toDateKey(existing.scheduledDate);
  const undoSnapshot = await snapshotExercisePlanForDates(userId, [date]);
  await prisma.scheduledExercise.delete({ where: { id } });
  await recalculateForDate(userId, date);
  const { markExercisesManuallyEdited } = await import('./exerciseRoutineService.js');
  await markExercisesManuallyEdited(userId, date);
  return { ok: true, undoSnapshot };
}

async function copyExercisesToDate(
  userId: string,
  programId: string,
  targetDate: Date,
  sourceExercises: Awaited<ReturnType<typeof getScheduledExercises>>,
  replace: boolean
) {
  if (replace) {
    await prisma.scheduledExercise.deleteMany({
      where: { userId, programId, scheduledDate: targetDate }
    });
  }

  if (!sourceExercises.length) return [];

  await prisma.scheduledExercise.createMany({
    data: sourceExercises.map((item) => ({
      programId,
      userId,
      exerciseId: item.exerciseId,
      scheduledDate: targetDate,
      sets: item.sets,
      reps: item.reps,
      speed: item.speed,
      durationSeconds: item.durationSeconds,
      distance: item.distance,
      weight: item.weight,
      status: ExerciseStatus.PLANNED,
      sortOrder: item.sortOrder
    }))
  });

  return getScheduledExercises(userId, toDateKey(targetDate));
}

export async function clearExercisesForDate(userId: string, date: string) {
  const program = await getActiveProgram(userId);
  if (!program) throw new Error('No active program found');

  await prisma.scheduledExercise.deleteMany({
    where: { userId, programId: program.id, scheduledDate: parseDateParam(date) }
  });
  await recalculateForDate(userId, date);
}

export async function copyExercisesToDates(
  userId: string,
  sourceDate: string,
  targetDates: string[],
  options: { clearDates?: string[]; clearUncheckedDays?: boolean; weekDates?: string[] } = {}
) {
  const program = await getActiveProgram(userId);
  if (!program) throw new Error('No active program found');

  const source = await getScheduledExercises(userId, sourceDate);
  const targets = [...new Set(targetDates.filter((date) => date !== sourceDate))];

  const clearDates =
    options.clearDates ??
    (options.clearUncheckedDays && options.weekDates?.length
      ? options.weekDates.filter((date) => date !== sourceDate && !targets.includes(date))
      : []);

  if (!targets.length && !clearDates.length) {
    throw new Error('Select workout weekdays to copy to, or enable clearing rest days.');
  }

  if (targets.length && !source.length) {
    throw new Error('There is no plan on this day to copy. Add exercises first, or only clear rest days.');
  }

  const affectedDates = [...new Set([...targets, ...clearDates])];
  const undoSnapshot = await snapshotExercisePlanForDates(userId, affectedDates);

  for (const target of targets) {
    await ensureDailyLogByUserId(userId, target);
    await copyExercisesToDate(userId, program.id, parseDateParam(target), source, true);
    await recalculateForDate(userId, target);
  }

  for (const date of [...new Set(clearDates)]) {
    await clearExercisesForDate(userId, date);
  }

  return {
    copiedDays: targets.length,
    targetDates: targets,
    clearedDays: clearDates.length,
    undoSnapshot
  };
}

export async function copyExercisesFromDate(
  userId: string,
  targetDate: string,
  sourceDate: string,
  options: { replace?: boolean } = {}
) {
  const program = await getActiveProgram(userId);
  if (!program) throw new Error('No active program found');

  const source = await getScheduledExercises(userId, sourceDate);
  if (!source.length) throw new Error(`No exercises found on ${sourceDate}`);

  await ensureDailyLogByUserId(userId, targetDate);
  const result = await copyExercisesToDate(
    userId,
    program.id,
    parseDateParam(targetDate),
    source,
    options.replace ?? true
  );
  await recalculateForDate(userId, targetDate);
  return result;
}

export async function copyExercisesFromPreviousDay(userId: string, targetDate: string) {
  const program = await getActiveProgram(userId);
  if (!program) throw new Error('No active program found');

  const target = parseDateParam(targetDate);
  const prior = await prisma.scheduledExercise.findFirst({
    where: { userId, programId: program.id, scheduledDate: { lt: target } },
    orderBy: { scheduledDate: 'desc' }
  });

  if (!prior) throw new Error('No prior day with exercises to copy');

  return copyExercisesFromDate(userId, targetDate, toDateKey(prior.scheduledDate), { replace: true });
}

export async function toggleSkipScheduledExercise(userId: string, id: string) {
  const existing = await prisma.scheduledExercise.findFirstOrThrow({ where: { id, userId } });
  if (existing.status === ExerciseStatus.SKIPPED) {
    return markScheduledExercise(userId, id, ExerciseStatus.PLANNED);
  }
  if (existing.status === ExerciseStatus.PLANNED) {
    return markScheduledExercise(userId, id, ExerciseStatus.SKIPPED);
  }
  throw new Error('Only planned exercises can be skipped');
}

export async function markScheduledExercise(userId: string, id: string, status: ExerciseStatus) {
  const existing = await prisma.scheduledExercise.findFirstOrThrow({ where: { id, userId } });
  const scheduled = await prisma.scheduledExercise.update({
    where: { id },
    data: { status },
    include: { exercise: true, log: true }
  });
  await recalculateForDate(userId, toDateKey(existing.scheduledDate));
  const { markExercisesManuallyEdited } = await import('./exerciseRoutineService.js');
  await markExercisesManuallyEdited(userId, toDateKey(existing.scheduledDate));
  return scheduled;
}

export type ExerciseActuals = {
  actualSets?: number | null;
  actualReps?: number | null;
  actualDurationSeconds?: number | null;
  actualDistance?: number | null;
  actualWeight?: number | null;
  difficulty?: Difficulty | null;
  notes?: string | null;
};

/** Null or missing means "not given", so marking done again never wipes a weight that was already logged. */
export function givenActuals(actuals: ExerciseActuals): ExerciseActuals {
  return Object.fromEntries(Object.entries(actuals).filter(([, value]) => value != null));
}

export async function markDone(userId: string, id: string, actuals: ExerciseActuals = {}) {
  const given = givenActuals(actuals);
  const { scheduled, scheduledDate } = await prisma.$transaction(async (tx) => {
    const existing = await tx.scheduledExercise.findFirstOrThrow({ where: { id, userId } });
    const updated = await tx.scheduledExercise.update({
      where: { id },
      data: { status: ExerciseStatus.DONE },
      include: { exercise: true, log: true }
    });
    await tx.exerciseLog.upsert({
      where: { scheduledExerciseId: id },
      update: { completed: true, completedAt: new Date(), ...given },
      create: { scheduledExerciseId: id, userId, completed: true, completedAt: new Date(), ...given }
    });
    const log = await tx.dailyLog.findUnique({
      where: { userId_date: { userId, date: existing.scheduledDate } }
    });
    if (log) await recalculateDailyLogTotals(log.id, tx);
    return { scheduled: updated, scheduledDate: existing.scheduledDate };
  });
  // Run outside the transaction: markExercisesManuallyEdited writes the same dailyLog row on
  // the global client, which would deadlock against the transaction's lock and time out (P2028).
  const { markExercisesManuallyEdited } = await import('./exerciseRoutineService.js');
  await markExercisesManuallyEdited(userId, toDateKey(scheduledDate));
  return scheduled;
}

export async function markAllPlannedExercisesDone(userId: string, date: string) {
  const planned = await getScheduledExercises(userId, date);
  const toComplete = planned.filter((item) => item.status === ExerciseStatus.PLANNED);
  for (const item of toComplete) {
    await markDone(userId, item.id);
  }
  return toComplete.map((item) => item.exercise.name);
}

export async function reorderScheduledExercises(userId: string, date: string, orderedIds: string[]) {
  const day = parseDateParam(date);
  const items = await prisma.scheduledExercise.findMany({
    where: { userId, scheduledDate: day },
    select: { id: true, status: true, sortOrder: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
  });

  const planned = items.filter((item) => item.status === ExerciseStatus.PLANNED);
  const completed = items.filter((item) => item.status !== ExerciseStatus.PLANNED);
  const plannedIds = new Set(planned.map((item) => item.id));

  if (orderedIds.length !== planned.length || orderedIds.some((id) => !plannedIds.has(id))) {
    throw new Error('Invalid exercise order');
  }

  await prisma.$transaction([
    ...orderedIds.map((id, index) =>
      prisma.scheduledExercise.update({ where: { id }, data: { sortOrder: index } })
    ),
    ...completed.map((item, index) =>
      prisma.scheduledExercise.update({
        where: { id: item.id },
        data: { sortOrder: orderedIds.length + index }
      })
    )
  ]);

  const { markExercisesManuallyEdited } = await import('./exerciseRoutineService.js');
  await markExercisesManuallyEdited(userId, date);

  return getScheduledExercises(userId, date);
}

export type ExercisePlanSnapshotItem = {
  exerciseId: string;
  sets: number | null;
  /** String scheme; number allowed for legacy undo snapshots. */
  reps: string | number | null;
  speed?: string | number | null;
  durationSeconds: number | null;
  distance: number | null;
  weight: number | null;
  status: ExerciseStatus;
  sortOrder: number;
};

export type ExerciseDayPlanSnapshot = {
  date: string;
  exercises: ExercisePlanSnapshotItem[];
};

export type ExercisePlanUndoSnapshot = {
  days: ExerciseDayPlanSnapshot[];
};

function toSnapshotItem(
  item: Awaited<ReturnType<typeof getScheduledExercises>>[number]
): ExercisePlanSnapshotItem {
  return {
    exerciseId: item.exerciseId,
    sets: item.sets,
    reps: item.reps,
    speed: item.speed,
    durationSeconds: item.durationSeconds,
    distance: item.distance == null ? null : Number(item.distance),
    weight: item.weight == null ? null : Number(item.weight),
    status: item.status,
    sortOrder: item.sortOrder
  };
}

export async function snapshotExercisePlanForDates(userId: string, dates: string[]): Promise<ExercisePlanUndoSnapshot> {
  const unique = [...new Set(dates)].sort();
  const days = await Promise.all(
    unique.map(async (date) => ({
      date,
      exercises: (await getScheduledExercises(userId, date)).map(toSnapshotItem)
    }))
  );
  return { days };
}

export async function restoreExercisePlanSnapshot(userId: string, days: ExerciseDayPlanSnapshot[]) {
  const program = await getActiveProgram(userId);
  if (!program) throw new Error('No active program found');
  if (!days.length) throw new Error('Nothing to restore');

  await prisma.$transaction(async (tx) => {
    for (const day of days) {
      await ensureDailyLogByUserId(userId, day.date);
      const scheduledDate = parseDateParam(day.date);

      await tx.scheduledExercise.deleteMany({
        where: { userId, programId: program.id, scheduledDate }
      });

      for (const [index, item] of day.exercises.entries()) {
        const scheduled = await tx.scheduledExercise.create({
          data: {
            programId: program.id,
            userId,
            exerciseId: item.exerciseId,
            scheduledDate,
            sets: item.sets,
            reps: normalizeRepScheme(item.reps),
            speed: normalizeSpeedScheme(item.speed),
            durationSeconds: item.durationSeconds,
            distance: item.distance,
            weight: item.weight,
            status: item.status,
            sortOrder: item.sortOrder ?? index
          }
        });

        if (item.status === ExerciseStatus.DONE) {
          await tx.exerciseLog.create({
            data: {
              scheduledExerciseId: scheduled.id,
              userId,
              completed: true,
              completedAt: new Date()
            }
          });
        }
      }

      const log = await tx.dailyLog.findUnique({
        where: { userId_date: { userId, date: scheduledDate } }
      });
      if (log) await recalculateDailyLogTotals(log.id, tx);
    }
  });

  return { restoredDays: days.length };
}
