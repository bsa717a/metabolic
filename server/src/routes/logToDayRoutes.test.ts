import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { MealSlotType, User } from '@prisma/client';
import Fastify from 'fastify';
import { prisma } from '../db/prisma.js';
import { addUtcDays, parseDateParam, toDateKey, userDayKey } from '../utils/dates.js';

process.env.DATABASE_URL ??= 'postgresql://metabolic:metabolic_password@localhost:5433/metabolic';

const TIME_ZONE = 'America/Denver';
const TARGETS = { calorieTarget: 2050, proteinTarget: 135, carbTarget: 218, fatTarget: 72 };
const TARGET_FIELDS = Object.keys(TARGETS) as Array<keyof typeof TARGETS>;

function dayKey(offset: number) {
  return toDateKey(addUtcDays(parseDateParam(userDayKey(TIME_ZONE)), offset));
}

describe('logging to a chosen day', () => {
  let routes: typeof import('./nutritionRoutes.js');
  let water: typeof import('./hydrationRoutes.js');
  let addMealItem: typeof import('../services/nutritionService.js').addMealItem;
  let owner: User;
  let programId: string;
  let dbReady = false;

  function appFor(actor: User) {
    const app = Fastify();
    const authenticate = async (request: { appUser?: User }) => {
      request.appUser = actor;
    };
    routes.registerCreateMealRoute(app, authenticate);
    water.registerWaterLogRoute(app, authenticate);
    return app;
  }

  async function slotMeal(app: ReturnType<typeof appFor>, date: string, slot: MealSlotType) {
    const response = await app.inject({
      method: 'POST', url: `/api/daily-logs/${date}/meals?timeZone=${TIME_ZONE}`, payload: { slot }
    });
    assert.equal(response.statusCode, 200, response.body);
    return response.json() as { id: string; name: string };
  }

  async function logOn(date: string) {
    return prisma.dailyLog.findUniqueOrThrow({
      where: { userId_date: { userId: owner.id, date: parseDateParam(date) } },
      include: { meals: { include: { items: true }, orderBy: { mealNumber: 'asc' } } }
    });
  }

  before(async () => {
    routes = await import('./nutritionRoutes.js');
    water = await import('./hydrationRoutes.js');
    ({ addMealItem } = await import('../services/nutritionService.js'));
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbReady = true;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("Can't reach database server")) throw error;
      return;
    }
    // Logging food or water evaluates badges, which need their definitions.
    await (await import('../services/gamificationService.js')).syncGamificationDefinitions();
    const suffix = randomUUID();
    owner = await prisma.user.create({
      data: {
        email: `log-day-${suffix}@test.local`, firebaseUid: suffix, firstName: 'Log', lastName: 'Day',
        role: 'USER', timezone: TIME_ZONE
      }
    });
    const program = await prisma.program.create({
      data: { userId: owner.id, name: 'Log day test', status: 'ACTIVE', startDate: parseDateParam(dayKey(-30)) }
    });
    programId = program.id;
    // Frozen plan targets that differ from the day's own, so a restamp would show.
    await prisma.planPeriod.create({
      data: {
        programId, effectiveDate: parseDateParam(dayKey(-30)),
        calorieTarget: 1500, proteinTarget: 100, carbTarget: 100, fatTarget: 50
      }
    });
  });

  after(async () => {
    if (owner) await prisma.user.delete({ where: { id: owner.id } });
    await prisma.$disconnect();
  });

  it('rejects bad and future days before touching the database', async (t) => {
    const app = appFor({ id: 'tester', role: 'USER', timezone: TIME_ZONE } as User);
    t.after(() => app.close());
    for (const date of [dayKey(1), '2026-02-30', 'yesterday']) {
      const meal = await app.inject({ method: 'POST', url: `/api/daily-logs/${date}/meals`, payload: { slot: 'LUNCH' } });
      assert.equal(meal.statusCode, 400, date);
      const drink = await app.inject({ method: 'POST', url: `/api/hydration/log?date=${date}`, payload: { amountOz: 8 } });
      assert.equal(drink.statusCode, 400, date);
    }
  });

  it('logs into the planned meal on a past day, leaving the plan and targets alone', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(owner);
    t.after(() => app.close());
    const date = dayKey(-3);
    const macros = { calories: 400, protein: 40, carbs: 30, fat: 10 };
    await prisma.dailyLog.create({
      data: {
        ...TARGETS, programId, userId: owner.id, date: parseDateParam(date),
        meals: {
          create: {
            userId: owner.id, mealNumber: 3, name: 'Lunch', plannedCalories: 450,
            items: { create: { type: 'PLANNED', nameSnapshot: 'Chicken', quantity: 6, unit: 'oz', ...macros } }
          }
        }
      }
    });

    const lunch = await slotMeal(app, date, 'LUNCH');
    const dinner = await slotMeal(app, date, 'DINNER');
    assert.equal((await slotMeal(app, date, 'DINNER')).id, dinner.id);
    await addMealItem(owner.id, lunch.id, { type: 'ACTUAL', nameSnapshot: 'Soup', calories: 200 });

    const log = await logOn(date);
    assert.deepEqual(log.meals.map((meal) => meal.name), ['Lunch', 'Dinner']);
    const planned = log.meals[0]!.items.filter((item) => item.type === 'PLANNED');
    assert.deepEqual(planned.map((item) => [item.nameSnapshot, Number(item.calories)]), [['Chicken', 400]]);
    assert.equal(Number(log.meals[0]!.plannedCalories), 450);
    assert.equal(log.meals[0]!.status, 'MODIFIED');
    assert.equal(Number(log.caloriesActual), 200);
    for (const field of TARGET_FIELDS) assert.equal(Number(log[field]), TARGETS[field]);
  });

  it('keeps the targets of a past day that had no meals yet', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(owner);
    t.after(() => app.close());
    for (const [offset, log] of [
      [-10, (date: string) => slotMeal(app, date, 'LUNCH')],
      [-11, (date: string) => app.inject({
        method: 'POST', url: `/api/hydration/log?date=${date}&timeZone=${TIME_ZONE}`, payload: { amountOz: 8 }
      })]
    ] as const) {
      const date = dayKey(offset);
      await prisma.dailyLog.create({ data: { ...TARGETS, programId, userId: owner.id, date: parseDateParam(date) } });
      await log(date);
      const after = await logOn(date);
      assert.ok(after.meals.length > 0);
      for (const field of TARGET_FIELDS) assert.equal(Number(after[field]), TARGETS[field], `${date} ${field}`);
    }
  });

  it('finds Lunch, not the first seeded meal, on a past day that was never opened', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(owner);
    t.after(() => app.close());
    const date = dayKey(-1);
    assert.equal((await slotMeal(app, date, 'LUNCH')).name.toLowerCase().includes('lunch'), true);
    assert.equal(await prisma.dailyLog.count({ where: { userId: owner.id, date: parseDateParam(dayKey(0)) } }), 0);
  });

  it('creates one meal when the same slot is requested twice at once', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(owner);
    t.after(() => app.close());
    const date = dayKey(-5);
    await prisma.dailyLog.create({
      data: {
        ...TARGETS, programId, userId: owner.id, date: parseDateParam(date),
        meals: { create: { userId: owner.id, mealNumber: 1, name: 'Logged today', status: 'UPCOMING' } }
      }
    });
    const [a, b] = await Promise.all([slotMeal(app, date, 'SNACK'), slotMeal(app, date, 'SNACK')]);
    assert.equal(a.id, b.id);
  });

  it('does not move the water streak back when an earlier day is filled in', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(owner);
    t.after(() => app.close());
    const where = { userId_streakType: { userId: owner.id, streakType: 'WATER_GOAL_DAILY' as const } };
    const lastCompletedDate = parseDateParam(dayKey(0));
    const streak = { currentCount: 4, bestCount: 4, lastCompletedDate };
    await prisma.userStreak.upsert({
      where, create: { userId: owner.id, streakType: 'WATER_GOAL_DAILY', ...streak }, update: streak
    });
    const response = await app.inject({
      method: 'POST', url: `/api/hydration/log?date=${dayKey(-1)}&timeZone=${TIME_ZONE}`, payload: { amountOz: 200 }
    });
    assert.equal(response.statusCode, 200, response.body);
    const updated = await prisma.userStreak.findUniqueOrThrow({ where });
    assert.equal(updated.currentCount, 4);
    assert.equal(updated.lastCompletedDate?.getTime(), lastCompletedDate.getTime());
  });
});
