import { BadgeStatus } from '@prisma/client';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planBadgeWrites } from './badgeWrites.js';

const badges = [
  {
    id: 'first-step',
    name: 'First Step',
    description: 'Complete the first logged meal.',
    icon: 'footprints',
    category: 'GETTING_STARTED' as const,
    requirementType: 'meals_logged',
    requirementThreshold: 1
  },
  {
    id: 'three-day',
    name: 'Three-Day Momentum',
    description: 'Log food for 3 consecutive days.',
    icon: 'flame',
    category: 'CONSISTENCY' as const,
    requirementType: 'food_logging_streak',
    requirementThreshold: 3
  }
];

describe('planBadgeWrites', () => {
  it('skips badges that are already correct and celebrates a new earn', () => {
    const now = new Date('2026-12-03T00:00:00.000Z');
    const writes = planBadgeWrites(
      { meals_logged: 2, food_logging_streak: 1 },
      [
        { badgeId: 'first-step', status: BadgeStatus.EARNED, progress: 1, earnedAt: now },
        { badgeId: 'three-day', status: BadgeStatus.IN_PROGRESS, progress: 1, earnedAt: null }
      ],
      now,
      badges
    );
    assert.deepEqual(writes, []);
  });

  it('plans an earn and a progress write without touching the other badges', () => {
    const now = new Date('2026-12-03T00:00:00.000Z');
    const writes = planBadgeWrites({ meals_logged: 1, food_logging_streak: 2 }, [], now, badges);
    assert.equal(writes.length, 2);
    assert.equal(writes[0]?.celebrate, true);
    assert.equal(writes[0]?.badgeId, 'first-step');
    assert.equal(writes[0]?.earnedAt, now);
    assert.equal(writes[1]?.celebrate, false);
    assert.equal(writes[1]?.status, BadgeStatus.IN_PROGRESS);
    assert.equal(writes[1]?.progress, 2);
    assert.equal(writes[1]?.earnedAt, null);
  });
});
