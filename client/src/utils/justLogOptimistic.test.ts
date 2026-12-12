import { describe, expect, it } from 'vitest';
import {
  claimFoodSave,
  reconcileSavedPending,
  sumActuals,
  withPendingActuals,
  type PendingActual
} from './justLogOptimistic';

function pending(overrides: Partial<PendingActual> & Pick<PendingActual, 'id' | 'saved'>): PendingActual {
  return {
    name: 'Apple',
    slot: 'SNACK',
    quantity: 1,
    unit: 'serving',
    calories: 95,
    protein: 0,
    carbs: 25,
    fat: 0,
    ...overrides
  };
}

describe('just log optimistic macros', () => {
  it('adds pending food onto actuals and leaves targets alone', () => {
    const log = {
      caloriesActual: 400,
      calorieTarget: 1800,
      proteinActual: 30,
      proteinTarget: 140,
      carbsActual: 40,
      carbTarget: 160,
      fatActual: 10,
      fatTarget: 60
    };
    const next = withPendingActuals(log, sumActuals([{ calories: 95, protein: 1, carbs: 25, fat: 0 }]));
    expect(next.caloriesActual).toBe(495);
    expect(next.proteinActual).toBe(31);
    expect(next.carbsActual).toBe(65);
    expect(next.fatActual).toBe(10);
    expect(next.calorieTarget).toBe(1800);
    expect(next.proteinTarget).toBe(140);
    expect(next.carbTarget).toBe(160);
    expect(next.fatTarget).toBe(60);
  });

  it('ignores a second claim while a save is in flight', () => {
    const lock = { current: false };
    expect(claimFoodSave(lock)).toBe(true);
    expect(claimFoodSave(lock)).toBe(false);
    lock.current = false;
    expect(claimFoodSave(lock)).toBe(true);
  });

  it('drops saved pendings only as the server list grows', () => {
    const items = [
      pending({ id: 'unsaved', saved: false, name: 'Pear' }),
      pending({ id: 'saved', saved: true, name: 'Apple' })
    ];
    const waiting = reconcileSavedPending(items, 2, 2);
    expect(waiting.pending.map((item) => item.id)).toEqual(['unsaved', 'saved']);
    expect(waiting.serverCount).toBe(2);

    const shrunk = reconcileSavedPending(items, 2, 1);
    expect(shrunk.pending.map((item) => item.id)).toEqual(['unsaved', 'saved']);
    expect(shrunk.serverCount).toBe(1);

    const landed = reconcileSavedPending(waiting.pending, waiting.serverCount, 3);
    expect(landed.pending.map((item) => item.id)).toEqual(['unsaved']);
    expect(landed.serverCount).toBe(3);
  });
});
