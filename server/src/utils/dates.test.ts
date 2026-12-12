import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveLogDay } from './dates.js';

const DENVER = 'America/Denver';
/** Dec 11, 17:30 in Denver, already Dec 12 in UTC. */
const DENVER_EVENING = new Date('2026-12-12T00:30:00Z');

function status(run: () => unknown) {
  try {
    run();
  } catch (error) {
    return (error as { statusCode?: number }).statusCode;
  }
  return 200;
}

describe('resolveLogDay', () => {
  it("defaults to the user's today, not the UTC day", () => {
    assert.deepEqual(resolveLogDay({}, DENVER, DENVER_EVENING), { dateKey: '2026-12-11', timeZone: DENVER, isPast: false });
    assert.equal(resolveLogDay(undefined, null, DENVER_EVENING).dateKey, '2026-12-12');
  });

  it('prefers the device timezone over the profile', () => {
    assert.equal(resolveLogDay({ timeZone: 'Asia/Tokyo' }, DENVER, DENVER_EVENING).dateKey, '2026-12-12');
    assert.equal(resolveLogDay({ timeZone: 'Not/AZone' }, DENVER, DENVER_EVENING).dateKey, '2026-12-11');
  });

  it('rolls over at local midnight in Denver', () => {
    const before = new Date('2026-12-12T06:59:59Z');
    const after = new Date('2026-12-12T07:00:00Z');
    assert.equal(resolveLogDay({}, DENVER, before).dateKey, '2026-12-11');
    assert.equal(status(() => resolveLogDay({ date: '2026-12-12' }, DENVER, before)), 400);
    assert.equal(resolveLogDay({}, DENVER, after).dateKey, '2026-12-12');
    assert.equal(resolveLogDay({ date: '2026-12-11' }, DENVER, after).isPast, true);
  });

  it('treats the same Denver date as today either side of midnight UTC', () => {
    for (const now of ['2026-12-11T23:59:00Z', '2026-12-12T00:01:00Z']) {
      const day = resolveLogDay({ date: '2026-12-11' }, DENVER, new Date(now));
      assert.deepEqual([day.dateKey, day.isPast], ['2026-12-11', false]);
    }
  });

  it('accepts past days and rejects future ones', () => {
    assert.equal(resolveLogDay({ date: '2026-12-10' }, DENVER, DENVER_EVENING).isPast, true);
    assert.equal(status(() => resolveLogDay({ date: '2026-12-12' }, DENVER, DENVER_EVENING)), 400);
    assert.equal(status(() => resolveLogDay({ date: '2026-12-13' }, null, DENVER_EVENING)), 400);
  });

  it('does not call a date future just because no timezone is known', () => {
    assert.equal(resolveLogDay({ date: '2026-12-12' }, null, new Date('2026-12-11T12:00:00Z')).dateKey, '2026-12-12');
  });

  it('rejects malformed dates instead of falling back to today', () => {
    for (const date of ['', '12/11/2026', '2026-1-2', '2026-02-30', '2026-13-01', 'yesterday', ['2026-12-10']]) {
      assert.equal(status(() => resolveLogDay({ date }, DENVER, DENVER_EVENING)), 400, String(date));
    }
  });
});
