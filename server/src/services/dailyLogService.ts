import { MealItemType, MealStatus, Prisma, ProgramMode, ProgramStatus, type Program, type ProgramMetric } from '@prisma/client';
import { prisma } from '../db/prisma.js';
import { parseDateParam, startOfUtcDay, toDateKey, userDayKey } from '../utils/dates.js';
import { dedupeMealsByNumber } from '../utils/dedupeMealsByNumber.js';
import { applyDefaultTemplateToNewLogOutsideTx } from './nutritionTemplateApply.js';
import { applyStructureMealsToLog, resyncCardMealsToFrozenPeriod } from './structureMealsApply.js';
import { applyDefaultTemplateToNewDayOutsideTx } from './exerciseTemplateApply.js';
import { resolvePlanForDate } from './planResolution.js';

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

const DEFAULT_MEALS: [number, string, string][] = [
  [1, 'Breakfast', '07:30'],
  [2, 'Snack', '10:30'],
  [3, 'Lunch', '12:30'],
  [4, 'Snack', '15:30'],
  [5, 'Dinner', '18:30']
];

function metricValue(metrics: ProgramMetric[], type: string) {
  return metrics.find((metric) => metric.metricType === type)?.currentValue;
}

async function copyMealsFromLog(sourceLogId: string, targetLogId: string, userId: string) {
  const sourceMeals = dedupeMealsByNumber(
    await prisma.meal.findMany({
      where: { dailyLogId: sourceLogId },
      include: { items: true },
      orderBy: { mealNumber: 'asc' }
    })
  );

  const existingNumbers = new Set(
    (
      await prisma.meal.findMany({
        where: { dailyLogId: targetLogId },
        select: { mealNumber: true }
      })
    ).map((meal) => meal.mealNumber)
  );

  for (const meal of sourceMeals) {
    if (existingNumbers.has(meal.mealNumber)) continue;
    const plannedItems = meal.items.filter((item) => item.type === MealItemType.PLANNED);
    if (!plannedItems.length && meal.status === MealStatus.PLANNED) continue;

    try {
      await prisma.meal.create({
        data: {
          dailyLogId: targetLogId,
          userId,
          mealNumber: meal.mealNumber,
          name: meal.name,
          plannedTime: meal.plannedTime,
          status: MealStatus.PLANNED,
          // Card-builder provenance travels with the copy so the builder reopens with the same picks.
          cardSelections: (meal.cardSelections ?? undefined) as Prisma.InputJsonValue | undefined,
          plannedCalories: meal.plannedCalories,
          plannedProtein: meal.plannedProtein,
          plannedCarbs: meal.plannedCarbs,
          plannedFat: meal.plannedFat,
          items: plannedItems.length
            ? {
                create: plannedItems.map((item) => ({
                  foodId: item.foodId,
                  type: MealItemType.PLANNED,
                  nameSnapshot: item.nameSnapshot,
                  quantity: item.quantity,
                  unit: item.unit,
                  calories: item.calories,
                  protein: item.protein,
                  carbs: item.carbs,
                  fat: item.fat
                }))
              }
            : undefined
        }
      });
      existingNumbers.add(meal.mealNumber);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
}

async function createDefaultMeals(dailyLogId: string, userId: string) {
  const existingNumbers = new Set(
    (
      await prisma.meal.findMany({
        where: { dailyLogId },
        select: { mealNumber: true }
      })
    ).map((meal) => meal.mealNumber)
  );

  for (const [mealNumber, name, plannedTime] of DEFAULT_MEALS) {
    if (existingNumbers.has(mealNumber)) continue;
    try {
      await prisma.meal.create({
        data: { dailyLogId, userId, mealNumber, name, plannedTime, status: MealStatus.PLANNED }
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
}

async function copyExercisesForDate(programId: string, userId: string, targetDate: Date) {
  const latestExerciseDay = await prisma.scheduledExercise.findFirst({
    where: { userId, programId },
    orderBy: { scheduledDate: 'desc' }
  });

  if (!latestExerciseDay) return;

  const templateExercises = await prisma.scheduledExercise.findMany({
    where: { userId, programId, scheduledDate: latestExerciseDay.scheduledDate },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }]
  });

  if (!templateExercises.length) return;

  await prisma.scheduledExercise.createMany({
    data: templateExercises.map((exercise) => ({
      programId,
      userId,
      exerciseId: exercise.exerciseId,
      scheduledDate: targetDate,
      sets: exercise.sets,
      reps: exercise.reps,
      speed: exercise.speed,
      durationSeconds: exercise.durationSeconds,
      distance: exercise.distance,
      weight: exercise.weight,
      status: 'PLANNED',
      sortOrder: exercise.sortOrder
    }))
  });
}

async function seedExercisesForDate(
  program: { id: string; defaultExerciseTemplateId: string | null },
  userId: string,
  targetDate: Date
) {
  const day = startOfUtcDay(targetDate);
  const dateKey = toDateKey(day);

  const log = await prisma.dailyLog.findUnique({
    where: { userId_date: { userId, date: day } },
    select: { exercisesInitializedAt: true }
  });
  if (log?.exercisesInitializedAt) return;

  const { getRoutineDaysForProgram, applyRoutineToDateIfNeeded } = await import('./exerciseRoutineService.js');
  const routineDays = await getRoutineDaysForProgram(program.id);
  if (routineDays?.length) {
    await prisma.$transaction(async (tx) => {
      await applyRoutineToDateIfNeeded(tx, program.id, userId, dateKey, routineDays);
    });
    return;
  }

  const existing = await prisma.scheduledExercise.count({
    where: { userId, programId: program.id, scheduledDate: day }
  });
  if (existing) return;

  if (program.defaultExerciseTemplateId) {
    await applyDefaultTemplateToNewDayOutsideTx(program, userId, targetDate);
    await markExercisesInitialized(userId, day);
    return;
  }

  await copyExercisesForDate(program.id, userId, targetDate);
}

async function markExercisesInitialized(userId: string, day: Date) {
  await prisma.dailyLog.updateMany({
    where: { userId, date: day, exercisesInitializedAt: null },
    data: { exercisesInitializedAt: new Date() }
  });
}

/** The plan week's frozen targets (formula era) win over template/fallback stamping. */
async function stampFrozenTargets(dailyLogId: string, program: Program, day: Date) {
  const period = await prisma.planPeriod.findFirst({
    where: { programId: program.id, effectiveDate: { lte: day }, calorieTarget: { not: null } },
    orderBy: { effectiveDate: 'desc' },
    select: { calorieTarget: true, proteinTarget: true, carbTarget: true, fatTarget: true }
  });
  if (!period) return;
  await prisma.dailyLog.update({
    where: { id: dailyLogId },
    data: {
      calorieTarget: period.calorieTarget!,
      proteinTarget: period.proteinTarget ?? undefined,
      carbTarget: period.carbTarget ?? undefined,
      fatTarget: period.fatTarget ?? undefined
    }
  });
}

async function markMealsInitialized(dailyLogId: string) {
  await prisma.dailyLog.update({
    where: { id: dailyLogId },
    data: { mealsInitializedAt: new Date() }
  });
}

type PlanProgram = Program & {
  metrics: ProgramMetric[];
  defaultNutritionTemplateId: string | null;
  defaultExerciseTemplateId: string | null;
};

async function seedMealsIfNeeded(
  userId: string,
  dailyLogId: string,
  day: Date,
  planProgramForDay: () => Promise<PlanProgram>,
  fallbackLogId?: string | null
) {
  const log = await prisma.dailyLog.findUnique({
    where: { id: dailyLogId },
    select: { mealsInitializedAt: true, _count: { select: { meals: true } } }
  });
  if (!log) return;
  if (log._count.meals > 0) {
    if (!log.mealsInitializedAt) await markMealsInitialized(dailyLogId);
    return;
  }

  const claimed = await prisma.$executeRaw`
    UPDATE "DailyLog"
    SET "mealsInitializedAt" = NOW()
    WHERE id = ${dailyLogId}
      AND NOT EXISTS (SELECT 1 FROM "Meal" WHERE "dailyLogId" = ${dailyLogId})
  `;
  if (claimed === 0) return;

  try {
    if (fallbackLogId) {
      await copyMealsFromLog(fallbackLogId, dailyLogId, userId);
    }
    const seeded = await prisma.meal.count({ where: { dailyLogId } });
    if (seeded > 0) return;

    const planProgram = await planProgramForDay();
    if (planProgram.defaultNutritionTemplateId) {
      await applyDefaultTemplateToNewLogOutsideTx(planProgram, dailyLogId, userId);
      await resyncCardMealsToFrozenPeriod(userId, dailyLogId, day);
    } else if (!(await applyStructureMealsToLog(userId, dailyLogId, day))) {
      await createDefaultMeals(dailyLogId, userId);
    }
  } catch (error) {
    await prisma.dailyLog.update({
      where: { id: dailyLogId },
      data: { mealsInitializedAt: null }
    });
    throw error;
  }
}

/**
 * `keepTargets` is for logging to a past day: filling in a missing meal list must not restamp the
 * targets that day already had. A day with no log yet still gets its starting targets.
 */
export type EnsureDailyLogOptions = { keepTargets?: boolean };

export async function ensureDailyLog(
  userId: string,
  program: Program & { metrics: ProgramMetric[] },
  targetDate: Date,
  { keepTargets = false }: EnsureDailyLogOptions = {}
) {
  const day = startOfUtcDay(targetDate);

  // The nutrition/exercise templates in effect for this date (weekly PlanPeriod), falling back to
  // the program defaults so programs without PlanPeriods behave exactly as before. Resolved only on
  // the branches that actually seed a plan — never on the hot path where the log already has meals.
  const planProgramForDay = async () => {
    const resolved = await resolvePlanForDate(program, day);
    return {
      ...program,
      defaultNutritionTemplateId: resolved.nutritionTemplateId,
      defaultExerciseTemplateId: resolved.exerciseTemplateId
    };
  };
  const existing = await prisma.dailyLog.findUnique({
    where: { userId_date: { userId, date: day } },
    include: { meals: true }
  });
  if (existing) {
    if (existing.meals.length === 0) {
      const priorLog = await prisma.dailyLog.findFirst({
        where: { userId, programId: program.id, date: { lt: day } },
        orderBy: { date: 'desc' },
        include: { meals: { include: { items: true }, orderBy: { mealNumber: 'asc' } } }
      });
      await seedMealsIfNeeded(
        userId,
        existing.id,
        day,
        planProgramForDay,
        priorLog?.meals.length ? priorLog.id : null
      );
      if (keepTargets) {
        // Seeding from a template stamps that template's targets on the log.
        const { calorieTarget, proteinTarget, carbTarget, fatTarget } = existing;
        await prisma.dailyLog.update({
          where: { id: existing.id },
          data: { calorieTarget, proteinTarget, carbTarget, fatTarget }
        });
      } else {
        await stampFrozenTargets(existing.id, program, day);
      }
    } else if (!existing.mealsInitializedAt) {
      await markMealsInitialized(existing.id);
    }
    return existing;
  }

  const priorLog = await prisma.dailyLog.findFirst({
    where: { userId, programId: program.id, date: { lt: day } },
    orderBy: { date: 'desc' },
    include: { meals: { include: { items: true }, orderBy: { mealNumber: 'asc' } } }
  });

  const fallbackLog = priorLog
    ?? (await prisma.dailyLog.findFirst({
      where: { userId, programId: program.id },
      orderBy: { date: 'desc' },
      include: { meals: { include: { items: true }, orderBy: { mealNumber: 'asc' } } }
    }));

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { waterGoalOz: true }
  });

  let dailyLog;
  let created = false;

  try {
    dailyLog = await prisma.dailyLog.create({
      data: {
        programId: program.id,
        userId,
        date: day,
        weight: fallbackLog?.weight ?? metricValue(program.metrics, 'WEIGHT'),
        bodyFat: fallbackLog?.bodyFat ?? metricValue(program.metrics, 'BODY_FAT'),
        waist: fallbackLog?.waist,
        calorieTarget: fallbackLog?.calorieTarget ?? metricValue(program.metrics, 'CALORIES') ?? 2200,
        proteinTarget: fallbackLog?.proteinTarget ?? metricValue(program.metrics, 'PROTEIN') ?? 190,
        carbTarget: fallbackLog?.carbTarget ?? 190,
        fatTarget: fallbackLog?.fatTarget ?? 70,
        waterTargetOz: fallbackLog?.waterTargetOz ?? user?.waterGoalOz ?? 64,
        mealsPlanned: fallbackLog?.meals.length ?? DEFAULT_MEALS.length,
        exercisesPlanned: fallbackLog?.exercisesPlanned ?? 4
      }
    });
    created = true;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      dailyLog = await prisma.dailyLog.findUnique({ where: { userId_date: { userId, date: day } } });
      if (!dailyLog) throw error;
    } else {
      throw error;
    }
  }

  if (!dailyLog) throw new Error('Could not create daily log');

  await seedMealsIfNeeded(
    userId,
    dailyLog.id,
    day,
    planProgramForDay,
    fallbackLog?.meals.length ? fallbackLog.id : null
  );
  await stampFrozenTargets(dailyLog.id, program, day);
  if (created) {
    await seedExercisesForDate(await planProgramForDay(), userId, day);
  }

  return dailyLog;
}

export async function userTodayDate(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { timezone: true }
  });
  return parseDateParam(userDayKey(user?.timezone ?? null));
}

export async function ensureTodayDailyLog(userId: string, program: Program & { metrics: ProgramMetric[] }) {
  const day = await userTodayDate(userId);
  return ensureDailyLog(userId, program, day);
}

const SELF_DIRECTED_PROGRAM_NAME = 'Food tracking';

/**
 * Gap A — "just log food" with no coach/plan. Returns the user's active program, or provisions a
 * lightweight SELF_DIRECTED one (no coach, no templates, no metrics, so DailyLog falls back to its
 * default targets) so logging works without a coached plan. If the user later onboards to coaching,
 * setupFirstProgram finds and upgrades this same active program rather than creating a second one.
 */
export async function ensureSelfDirectedProgram(userId: string) {
  const existing = await prisma.program.findFirst({
    where: { userId, status: ProgramStatus.ACTIVE },
    include: { metrics: true }
  });
  if (existing) return existing;

  const today = await userTodayDate(userId);
  try {
    await prisma.program.create({
      data: {
        userId,
        name: SELF_DIRECTED_PROGRAM_NAME,
        status: ProgramStatus.ACTIVE,
        mode: ProgramMode.SELF_DIRECTED,
        startDate: today
      }
    });
  } catch (error) {
    // Tolerate a concurrent provision; fall through to re-read the active program.
    if (!(error instanceof Prisma.PrismaClientKnownRequestError)) throw error;
  }
  return prisma.program.findFirst({
    where: { userId, status: ProgramStatus.ACTIVE },
    include: { metrics: true }
  });
}

export async function ensureDailyLogByUserId(userId: string, date: string, options?: EnsureDailyLogOptions) {
  const program = await prisma.program.findFirst({
    where: { userId, status: ProgramStatus.ACTIVE },
    include: { metrics: true }
  });
  if (!program) return null;
  const day = parseDateParam(date);
  return ensureDailyLog(userId, program, day, options);
}

export async function ensureTodayDailyLogByUserId(userId: string) {
  const day = await userTodayDate(userId);
  const program = await prisma.program.findFirst({
    where: { userId, status: ProgramStatus.ACTIVE },
    include: { metrics: true }
  });
  if (!program) return null;
  return ensureDailyLog(userId, program, day);
}
