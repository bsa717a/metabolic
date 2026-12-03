import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { User } from '@prisma/client';
import Fastify from 'fastify';
import { prisma } from '../db/prisma.js';

let registerMealItemAmountRoute: typeof import('./nutritionRoutes.js').registerMealItemAmountRoute;

process.env.DATABASE_URL ??= 'postgresql://metabolic:metabolic_password@localhost:5433/metabolic';

function appFor(actor?: User) {
  const app = Fastify();
  if (actor) {
    registerMealItemAmountRoute(app, async (request) => {
      request.appUser = actor;
    });
  } else {
    registerMealItemAmountRoute(app);
  }
  return app;
}

function patch(app: ReturnType<typeof appFor>, itemId: string, payload: object) {
  return app.inject({ method: 'PATCH', url: `/api/meal-items/${itemId}/amount`, payload });
}

describe('logged food amount API', () => {
  const suffix = randomUUID();
  const targets = { calorieTarget: 2050, proteinTarget: 135, carbTarget: 218, fatTarget: 72 };
  let owner: User;
  let mealId: string;
  let itemId: string;
  let plannedId: string;
  let foodId: string;
  let dailyLogId: string;
  let programId: string;
  let dbReady = false;

  before(async () => {
    ({ registerMealItemAmountRoute } = await import('./nutritionRoutes.js'));
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbReady = true;
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("Can't reach database server")) throw error;
      return;
    }
    owner = await prisma.user.create({
      data: { email: `amount-${suffix}@test.local`, firebaseUid: suffix, firstName: 'Logged', lastName: 'Food', role: 'USER' }
    });
    const program = await prisma.program.create({
      data: {
        userId: owner.id, name: 'Amount test', status: 'ACTIVE', startDate: new Date('2026-09-01'),
        pinnedCalorieTarget: 2400, pinnedProteinTarget: 155, pinnedCarbTarget: 235, pinnedFatTarget: 77
      }
    });
    programId = program.id;
    const log = await prisma.dailyLog.create({
      data: { ...targets, programId: program.id, userId: owner.id, date: new Date('2026-09-02') }
    });
    dailyLogId = log.id;
    const meal = await prisma.meal.create({
      data: { dailyLogId, userId: owner.id, mealNumber: 1, name: 'Breakfast', plannedCalories: 175 }
    });
    mealId = meal.id;
    const macros = { calories: 150, protein: 5, carbs: 27, fat: 3 };
    const food = await prisma.food.create({
      data: { name: 'Oats', servingSize: 40, servingUnit: 'g', ...macros }
    });
    foodId = food.id;
    const snapshot = { mealId, foodId, nameSnapshot: food.name, quantity: 40, unit: 'g', ...macros };
    plannedId = (await prisma.mealItem.create({ data: { ...snapshot, type: 'PLANNED' } })).id;
    itemId = (await prisma.mealItem.create({ data: { ...snapshot, type: 'ACTUAL' } })).id;
  });

  after(async () => {
    if (owner) await prisma.user.delete({ where: { id: owner.id } });
    if (foodId) await prisma.food.delete({ where: { id: foodId } });
    await prisma.$disconnect();
  });

  it('requires authentication', async (t) => {
    const app = appFor();
    t.after(() => app.close());
    assert.equal((await patch(app, 'missing', { quantity: 1 })).statusCode, 401);
  });

  it('rejects invalid amounts and extra fields before touching the database', async (t) => {
    const app = appFor({ id: 'tester', role: 'USER' } as User);
    t.after(() => app.close());
    for (const payload of [{}, { quantity: '1' }, { quantity: null }, { quantity: 0 }, { quantity: -1 },
      { quantity: 1.001 }, { quantity: 10000.01 }, { quantity: 1, calories: 5 }, { quantity: 1, ...targets }]) {
      assert.equal((await patch(app, 'missing', payload)).statusCode, 400, JSON.stringify(payload));
    }
  });

  it('hides another user’s item and rejects planned items', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const stranger = appFor({ id: 'other-user', role: 'USER' } as User);
    const self = appFor(owner);
    t.after(async () => { await Promise.all([stranger.close(), self.close()]); });
    assert.equal((await patch(stranger, itemId, { quantity: 60 })).statusCode, 404);
    assert.equal((await patch(self, plannedId, { quantity: 60 })).statusCode, 404);
    assert.equal(Number((await prisma.mealItem.findUniqueOrThrow({ where: { id: itemId } })).quantity), 40);
  });

  it('keeps legacy food with nutrition but no usable original quantity intact', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(owner);
    t.after(() => app.close());
    const legacy = await prisma.mealItem.create({
      data: { mealId, nameSnapshot: 'Legacy', quantity: 0, unit: 'serving', type: 'ACTUAL', calories: 100, protein: 3, carbs: 10, fat: 5 }
    });
    try {
      assert.equal((await patch(app, legacy.id, { quantity: 1 })).statusCode, 422);
      const unchanged = await prisma.mealItem.findUniqueOrThrow({ where: { id: legacy.id } });
      assert.equal(Number(unchanged.quantity), 0);
      assert.equal(Number(unchanged.calories), 100);
    } finally {
      await prisma.mealItem.delete({ where: { id: legacy.id } });
    }
  });

  it('leaves a matching unlinked actual unlinked after changing its amount', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(owner);
    t.after(() => app.close());
    const { nameSnapshot, foodId, quantity, unit, calories, protein, carbs, fat } =
      await prisma.mealItem.findUniqueOrThrow({ where: { id: plannedId } });
    const actual = await prisma.mealItem.create({
      data: { mealId, type: 'ACTUAL', nameSnapshot, foodId, quantity, unit, calories, protein, carbs, fat }
    });
    t.after(async () => { await prisma.mealItem.delete({ where: { id: actual.id } }); });
    assert.equal(actual.linkedPlannedItemId, null);
    const response = await patch(app, actual.id, { quantity: 50 });
    assert.equal(response.statusCode, 200, response.body);
    assert.equal(response.json().linkedPlannedItemId, null);
    const updated = await prisma.mealItem.findUniqueOrThrow({ where: { id: actual.id } });
    assert.equal(Number(updated.quantity), 50);
    assert.equal(updated.linkedPlannedItemId, null);
  });

  it('scales the stored snapshot, preserves the plan link, and updates actual totals without changing targets', async (t) => {
    if (!dbReady) return t.skip('PostgreSQL is unavailable');
    const app = appFor(owner);
    t.after(() => app.close());
    await prisma.mealItem.update({ where: { id: itemId }, data: { linkedPlannedItemId: plannedId } });
    await prisma.meal.update({ where: { id: mealId }, data: { status: 'EATEN_AS_PLANNED' } });
    const response = await patch(app, itemId, { quantity: 60 });
    assert.equal(response.statusCode, 200, response.body);
    const item = response.json();
    assert.equal(item.id, itemId);
    assert.equal(item.linkedPlannedItemId, plannedId);
    assert.equal(item.unit, 'g');
    assert.deepEqual([item.quantity, item.calories, item.protein, item.carbs, item.fat].map(Number), [60, 225, 7.5, 40.5, 4.5]);
    const meal = await prisma.meal.findUniqueOrThrow({ where: { id: mealId } });
    assert.equal(meal.status, 'EATEN_AS_PLANNED');
    assert.equal((await prisma.mealItem.findUniqueOrThrow({ where: { id: itemId } })).linkedPlannedItemId, plannedId);
    assert.equal(Number(meal.actualCalories), 225);
    assert.equal(Number(meal.plannedCalories), 175);

    const program = await prisma.program.findUniqueOrThrow({ where: { id: programId } });
    assert.deepEqual(
      [program.pinnedCalorieTarget, program.pinnedProteinTarget, program.pinnedCarbTarget, program.pinnedFatTarget].map(Number),
      [2400, 155, 235, 77]
    );
    const log = await prisma.dailyLog.findUniqueOrThrow({ where: { id: dailyLogId } });
    assert.deepEqual([log.caloriesActual, log.proteinActual, log.carbsActual, log.fatActual].map(Number), [225, 7.5, 40.5, 4.5]);
    for (const [field, value] of Object.entries(targets)) {
      assert.equal(Number(log[field as keyof typeof targets]), value);
    }
    assert.equal(Number(log.complianceScore), 8.3);
  });
});
