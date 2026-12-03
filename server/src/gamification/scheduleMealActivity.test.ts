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
});
