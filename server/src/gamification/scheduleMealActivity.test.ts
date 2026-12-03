import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scheduleMealActivity } from './scheduleMealActivity.js';

describe('scheduleMealActivity', () => {
  it('returns before progression finishes', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let finished = false;
    const notify = async () => {
      await gate;
      finished = true;
      return [];
    };

    scheduleMealActivity('user-1', 'meal-1', notify);
    await Promise.resolve();
    assert.equal(finished, false);

    release();
    await gate;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(finished, true);
  });

  it('runs one evaluation per user and queues a single rerun', async () => {
    const calls: string[] = [];
    let releaseFirst: () => void = () => {};
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const notify = async (userId: string, mealId: string) => {
      calls.push(`${userId}:${mealId}`);
      if (calls.length === 1) await firstGate;
      return [];
    };

    scheduleMealActivity('user-coalesce', 'meal-1', notify);
    scheduleMealActivity('user-coalesce', 'meal-2', notify);
    scheduleMealActivity('user-coalesce', 'meal-3', notify);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, ['user-coalesce:meal-1']);

    releaseFirst();
    await firstGate;
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(calls, ['user-coalesce:meal-1', 'user-coalesce:meal-3']);
  });

  it('does not block a different user behind an in-flight run', async () => {
    let releaseA: () => void = () => {};
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const started: string[] = [];
    const notify = async (userId: string) => {
      started.push(userId);
      if (userId === 'user-a') await gateA;
      return [];
    };

    scheduleMealActivity('user-a', 'meal-a', notify);
    scheduleMealActivity('user-b', 'meal-b', notify);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(started, ['user-a', 'user-b']);

    releaseA();
    await gateA;
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
