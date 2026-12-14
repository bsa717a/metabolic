import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { getExerciseHistory, getLastExerciseLifts } from './exerciseHistoryService.js';
import { givenActuals } from './exerciseService.js';

type Db = NonNullable<Parameters<typeof getExerciseHistory>[3]>;
type Query = { where: Prisma.ScheduledExerciseWhereInput; take?: number; distinct?: string[] };

function row(exerciseId: string, date: string, weight: number, reps: number | null, sets: number | null) {
  return {
    exerciseId,
    scheduledDate: new Date(`${date}T00:00:00Z`),
    log: { actualWeight: new Prisma.Decimal(weight), actualReps: reps, actualSets: sets }
  };
}

/** Records each query and returns canned rows. */
function stubDb(rows: ReturnType<typeof row>[], best: ReturnType<typeof row> | null = null) {
  const many: Query[] = [];
  const first: Query[] = [];
  const db = {
    scheduledExercise: {
      findMany: async (query: Query) => {
        many.push(query);
        return rows;
      },
      findFirst: async (query: Query) => {
        first.push(query);
        return best;
      }
    }
  } as unknown as Db;
  return { db, many, first };
}

describe('getLastExerciseLifts', () => {
  it('returns plain numbers and date keys', async () => {
    const { db } = stubDb([row('bench', '2026-12-07', 137.5, 8, 3), row('row', '2026-12-05', 90, null, null)]);
    assert.deepEqual(await getLastExerciseLifts('me', ['bench', 'row'], '2026-12-14', db), [
      { exerciseId: 'bench', date: '2026-12-07', weight: 137.5, reps: 8, sets: 3 },
      { exerciseId: 'row', date: '2026-12-05', weight: 90, reps: null, sets: null }
    ]);
  });

  it('reads only this user’s completed, weighted logs before the day', async () => {
    const { db, many } = stubDb([]);
    await getLastExerciseLifts('me', ['bench'], '2026-12-14', db);
    assert.deepEqual(many[0]?.where, {
      userId: 'me',
      log: { is: { userId: 'me', completed: true, actualWeight: { not: null } } },
      exerciseId: { in: ['bench'] },
      scheduledDate: { lt: new Date('2026-12-14T00:00:00Z') }
    });
    assert.deepEqual(many[0]?.distinct, ['exerciseId']);
  });
});

describe('getExerciseHistory', () => {
  it('returns the best lift and the sessions', async () => {
    const { db, many, first } = stubDb(
      [row('bench', '2026-12-07', 135, 8, 3), row('bench', '2026-11-30', 145, 5, 3)],
      row('bench', '2026-11-30', 145, 5, 3)
    );
    assert.deepEqual(await getExerciseHistory('me', 'bench', 10, db), {
      best: { weight: 145, reps: 5, date: '2026-11-30' },
      sessions: [
        { date: '2026-12-07', weight: 135, reps: 8, sets: 3 },
        { date: '2026-11-30', weight: 145, reps: 5, sets: 3 }
      ]
    });
    assert.equal(many[0]?.take, 10);
    for (const query of [many[0], first[0]]) {
      assert.equal(query?.where.userId, 'me');
      assert.equal(query?.where.exerciseId, 'bench');
      assert.equal((query?.where.log as { is: { userId: string } }).is.userId, 'me');
    }
  });

  it('has no best before anything is logged', async () => {
    assert.deepEqual(await getExerciseHistory('me', 'bench', 10, stubDb([]).db), { best: null, sessions: [] });
  });
});

describe('givenActuals', () => {
  it('drops nulls so a later mark-done keeps the logged weight', () => {
    assert.deepEqual(givenActuals({}), {});
    assert.deepEqual(givenActuals({ actualWeight: null, actualReps: undefined, actualSets: 3 }), { actualSets: 3 });
  });

  it('keeps an explicit zero', () => {
    assert.deepEqual(givenActuals({ actualWeight: 0 }), { actualWeight: 0 });
  });
});
