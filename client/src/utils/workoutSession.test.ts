import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ScheduledExercise } from '../types';
import {
  SESSION_PREFS_KEY,
  SESSION_STORAGE_KEY,
  actualsForExercise,
  clearSession,
  hasStoredSessionForDate,
  loadSession,
  loadSessionPrefs,
  remainingMs,
  saveSession,
  saveSessionPrefs,
  sessionReducer,
  lastLiftFor,
  sessionSummary,
  sessionWeight,
  shouldAutoAdvanceAfterRest,
  shouldAutoCompleteTimedSet,
  showsWeightStepper,
  startSession,
  toMeta,
  type WorkoutSessionState
} from './workoutSession';

function ex(id: string, status: string, presc: Partial<ScheduledExercise> = {}): ScheduledExercise {
  return {
    id,
    status,
    sets: null,
    reps: null,
    durationSeconds: null,
    distance: null,
    weight: null,
    exercise: { name: id, bodyPart: null, description: null, howToVideoUrl: null },
    ...presc
  };
}

const REST_SET_MS = 45 * 1000;
const REST_EX_MS = 45 * 1000;

describe('startSession', () => {
  it('captures PLANNED-only order and starts on the first exercise', () => {
    const s = startSession(
      '2026-07-20',
      [ex('a', 'PLANNED', { sets: 3, reps: '10' }), ex('done', 'DONE'), ex('b', 'PLANNED', { sets: 1 })],
      1000
    );
    expect(s.order).toEqual(['a', 'b']);
    expect(s.phase).toBe('exercise');
    expect(s.currentIndex).toBe(0);
    expect(s.currentSet).toBe(1);
    expect(s.startedAtMs).toBe(1000);
  });

  it('goes straight to summary when nothing is planned', () => {
    const s = startSession('2026-07-20', [ex('done', 'DONE')], 1000);
    expect(s.phase).toBe('summary');
    expect(s.order).toEqual([]);
  });

  it('arms a duration countdown for duration-based exercises', () => {
    const s = startSession('2026-07-20', [ex('c', 'PLANNED', { durationSeconds: 120 })], 1000);
    expect(s.durationEndsAtMs).toBe(1000 + 120 * 1000);
    expect(remainingMs(s, 1000)).toBe(120_000);
    expect(shouldAutoCompleteTimedSet(s)).toBe(true);
  });

  it('arms a per-set countdown when sets and duration are both set', () => {
    const s = startSession('2026-07-20', [ex('a', 'PLANNED', { sets: 3, durationSeconds: 30 })], 1000);
    expect(s.durationEndsAtMs).toBe(1000 + 30_000);
    expect(shouldAutoCompleteTimedSet(s)).toBe(true);
  });

  it('does not arm a work timer for rep-only sets', () => {
    const s = startSession('d', [ex('a', 'PLANNED', { sets: 3, reps: '10' })], 1000);
    expect(s.durationEndsAtMs).toBeNull();
    expect(shouldAutoCompleteTimedSet(s)).toBe(false);
  });
});

describe('COMPLETE_SET', () => {
  it('rests between sets and advances the set counter', () => {
    const s0 = startSession('d', [ex('a', 'PLANNED', { sets: 3, reps: '10' })], 1000);
    const s1 = sessionReducer(s0, { type: 'COMPLETE_SET', nowMs: 2000 });
    expect(s1.phase).toBe('rest');
    expect(s1.currentSet).toBe(2);
    expect(s1.restEndsAtMs).toBe(2000 + REST_SET_MS);
    expect(s1.perExercise.a.setsDone).toBe(1);
  });

  it('completes the exercise on the final set and rests before the next', () => {
    let s = startSession('d', [ex('a', 'PLANNED', { sets: 2 }), ex('b', 'PLANNED', { sets: 1 })], 1000);
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 }); // set1 -> rest
    s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 3000 }); // -> set2
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 4000 }); // set2 -> exercise complete
    expect(s.perExercise.a.outcome).toBe('done');
    expect(s.phase).toBe('rest');
    expect(s.currentIndex).toBe(1);
    expect(s.currentSet).toBe(1);
    expect(s.restEndsAtMs).toBe(4000 + REST_EX_MS);
  });

  it('finishes the workout after the last exercise', () => {
    let s = startSession('d', [ex('a', 'PLANNED', { sets: 1 })], 1000);
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 });
    expect(s.phase).toBe('summary');
    expect(s.perExercise.a.outcome).toBe('done');
  });
});

describe('rest timers', () => {
  const rest = sessionReducer(startSession('d', [ex('a', 'PLANNED', { sets: 3 })], 1000), {
    type: 'COMPLETE_SET',
    nowMs: 2000
  });

  it('remainingMs clamps to zero once the deadline passes (backgrounding)', () => {
    expect(remainingMs(rest, 2000)).toBe(REST_SET_MS);
    expect(remainingMs(rest, 9_999_999)).toBe(0);
  });

  it('PAUSE freezes remaining and RESUME rebases the deadline', () => {
    const paused = sessionReducer(rest, { type: 'PAUSE', nowMs: 12_000 });
    expect(paused.pausedRemainingMs).toBe(2000 + REST_SET_MS - 12_000);
    expect(remainingMs(paused, 9_999_999)).toBe(paused.pausedRemainingMs);
    const resumed = sessionReducer(paused, { type: 'RESUME', nowMs: 20_000 });
    expect(resumed.pausedRemainingMs).toBeNull();
    expect(resumed.restEndsAtMs).toBe(20_000 + (2000 + REST_SET_MS - 12_000));
  });

  it('ADJUST_REST_15 +1 extends the timer and raises set + exercise intervals', () => {
    const ext = sessionReducer(rest, { type: 'ADJUST_REST_15', delta: 1, nowMs: 5000 });
    expect(ext.restEndsAtMs).toBe(rest.restEndsAtMs! + 15_000);
    expect(ext.settings.restSetSec).toBe(60);
    expect(ext.settings.restExerciseSec).toBe(60);
  });

  it('ADJUST_REST_15 -1 shortens the timer and lowers set + exercise intervals', () => {
    const shortened = sessionReducer(rest, { type: 'ADJUST_REST_15', delta: -1, nowMs: 5000 });
    expect(shortened.restEndsAtMs).toBe(rest.restEndsAtMs! - 15_000);
    expect(shortened.settings.restSetSec).toBe(30);
    expect(shortened.settings.restExerciseSec).toBe(30);
  });

  it('adjusted rest carries from between-set into between-exercise rest', () => {
    let s = startSession(
      'd',
      [ex('a', 'PLANNED', { sets: 2 }), ex('b', 'PLANNED', { sets: 1 })],
      1000
    );
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 }); // between-set rest
    s = sessionReducer(s, { type: 'ADJUST_REST_15', delta: 1, nowMs: 3000 }); // 45 → 60
    s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 4000 });
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 5000 }); // finish exercise a → between-exercise rest
    expect(s.phase).toBe('rest');
    expect(s.currentSet).toBe(1);
    expect(s.settings.restExerciseSec).toBe(60);
    expect(s.restEndsAtMs).toBe(5000 + 60_000);
  });

  it('SKIP_REST resumes the exercise at the pending set', () => {
    const resumed = sessionReducer(rest, { type: 'SKIP_REST', nowMs: 8000 });
    expect(resumed.phase).toBe('exercise');
    expect(resumed.currentSet).toBe(2);
    expect(resumed.restEndsAtMs).toBeNull();
  });
});

describe('shouldAutoAdvanceAfterRest', () => {
  /** Rest after the first set of `a` (3 sets), or between `a` and `b` when `a` has one set. */
  function restBefore(next: Partial<ScheduledExercise>, sameExercise: boolean) {
    const exercises = sameExercise
      ? [ex('a', 'PLANNED', { sets: 3, ...next })]
      : [ex('a', 'PLANNED', { sets: 1, reps: '10' }), ex('b', 'PLANNED', next)];
    return sessionReducer(startSession('d', exercises, 1000), { type: 'COMPLETE_SET', nowMs: 2000 });
  }

  it('auto-advances between sets of a rep exercise', () => {
    const s = restBefore({ reps: '10' }, true);
    expect(s.phase).toBe('rest');
    expect(s.currentSet).toBe(2);
    expect(shouldAutoAdvanceAfterRest(s)).toBe(true);
  });

  it('auto-advances between timed sets of the same exercise', () => {
    const s = restBefore({ durationSeconds: 30 }, true);
    expect(s.currentSet).toBe(2);
    expect(shouldAutoAdvanceAfterRest(s)).toBe(true);
  });

  it('auto-advances into a new rep, distance, or open-ended exercise', () => {
    for (const next of [{ sets: 3, reps: '10' }, { distance: 2 }, {}]) {
      const s = restBefore(next, false);
      expect(s.phase).toBe('rest');
      expect(s.currentSet).toBe(1);
      expect(shouldAutoAdvanceAfterRest(s)).toBe(true);
    }
  });

  it('waits for Start before a new timed exercise (timed sets or a single duration)', () => {
    for (const next of [{ sets: 3, durationSeconds: 30 }, { durationSeconds: 300 }]) {
      const s = restBefore(next, false);
      expect(s.phase).toBe('rest');
      expect(s.currentSet).toBe(1);
      expect(shouldAutoAdvanceAfterRest(s)).toBe(false);
    }
  });

  it('is false outside rest', () => {
    const s = startSession('d', [ex('a', 'PLANNED', { sets: 3, reps: '10' })], 1000);
    expect(s.phase).toBe('exercise');
    expect(shouldAutoAdvanceAfterRest(s)).toBe(false);
  });
});

describe('SKIP_EXERCISE', () => {
  it('marks skipped and advances with no rest', () => {
    const s0 = startSession('d', [ex('a', 'PLANNED', { sets: 3 }), ex('b', 'PLANNED', { sets: 1 })], 1000);
    const s1 = sessionReducer(s0, { type: 'SKIP_EXERCISE', nowMs: 3000 });
    expect(s1.perExercise.a.outcome).toBe('skipped');
    expect(s1.currentIndex).toBe(1);
    expect(s1.phase).toBe('exercise');
  });
});

describe('RECONCILE', () => {
  it('drops deleted and externally-completed exercises we did not touch', () => {
    const s0 = startSession(
      'x',
      [ex('a', 'PLANNED', { sets: 1 }), ex('b', 'PLANNED', { sets: 1 }), ex('c', 'PLANNED', { sets: 1 })],
      1000
    );
    // b deleted server-side, c completed on another device.
    const server = [ex('a', 'PLANNED', { sets: 1 }), ex('c', 'DONE', { sets: 1 })];
    const r = sessionReducer(s0, { type: 'RECONCILE', exercises: server, nowMs: 2000 });
    expect(r.order).toEqual(['a']);
    expect(r.currentIndex).toBe(0);
  });

  it('advances to the next pending exercise when the current one vanishes', () => {
    const s0 = startSession('x', [ex('a', 'PLANNED', { sets: 1 }), ex('b', 'PLANNED', { sets: 1 })], 1000);
    const server = [ex('b', 'PLANNED', { sets: 1 })]; // a deleted
    const r = sessionReducer(s0, { type: 'RECONCILE', exercises: server, nowMs: 2000 });
    expect(r.order).toEqual(['b']);
    expect(r.currentIndex).toBe(0);
    expect(r.phase).toBe('exercise');
  });

  it('retains exercises we already completed even if the server dropped them', () => {
    let s = startSession(
      'x',
      [ex('a', 'PLANNED', { sets: 1 }), ex('b', 'PLANNED', { sets: 1 }), ex('c', 'PLANNED', { sets: 1 })],
      1000
    );
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 1500 }); // finish a
    const server = [ex('b', 'PLANNED', { sets: 1 }), ex('c', 'PLANNED', { sets: 1 })]; // a gone from server
    const r = sessionReducer(s, { type: 'RECONCILE', exercises: server, nowMs: 3000 });
    expect(r.order).toContain('a');
  });
});

describe('actualsForExercise', () => {
  it('logs elapsed duration seconds (not only the prescription)', () => {
    let s = startSession('d', [ex('c', 'PLANNED', { durationSeconds: 20 * 60 })], 1000);
    // ~10 minutes into a 20-minute block
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 1000 + 10 * 60_000 });
    expect(actualsForExercise(s, 'c')).toEqual({ actualDurationSeconds: 10 * 60 });
  });

  it('keeps a manually adjusted duration when completing', () => {
    let s = startSession('d', [ex('c', 'PLANNED', { durationSeconds: 20 * 60 })], 1000);
    s = sessionReducer(s, {
      type: 'ADJUST_ACTUALS',
      patch: { durationSeconds: 12 * 60 },
      nowMs: 1500
    });
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 });
    expect(actualsForExercise(s, 'c')).toEqual({ actualDurationSeconds: 12 * 60 });
  });

  it('sends actualDistance for distance-based exercises', () => {
    let s = startSession('d', [ex('run', 'PLANNED', { distance: 3.1 })], 1000);
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 });
    expect(actualsForExercise(s, 'run')).toEqual({ actualDistance: 3.1 });
  });

  it('sends set/rep actuals for set-based exercises', () => {
    let s = startSession('d', [ex('a', 'PLANNED', { sets: 2, reps: '10', weight: 135 })], 1000);
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 });
    expect(actualsForExercise(s, 'a')).toEqual({ actualSets: 1, actualReps: 10, actualWeight: 135 });
  });

  it('sums elapsed time across timed sets and keeps entered reps', () => {
    let s = startSession(
      'd',
      [ex('a', 'PLANNED', { sets: 3, reps: '10', durationSeconds: 30 })],
      1000
    );
    // Set 1 finished 10s in (not the full 30s).
    s = sessionReducer(s, { type: 'ADJUST_ACTUALS', patch: { reps: 8 }, nowMs: 1500 });
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 1000 + 10_000 });
    expect(s.phase).toBe('rest');
    expect(s.currentSet).toBe(2);
    expect(s.perExercise.a.setsDone).toBe(1);
    expect(s.perExercise.a.actualDurationSeconds).toBe(10);
    expect(s.perExercise.a.actualReps).toBeUndefined();

    s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 20_000 });
    expect(s.phase).toBe('exercise');
    expect(s.durationEndsAtMs).toBe(20_000 + 30_000);
    expect(shouldAutoCompleteTimedSet(s)).toBe(true);

    // Set 2 runs the full cap.
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 20_000 + 30_000 });
    expect(s.perExercise.a.actualDurationSeconds).toBe(40);
    expect(s.currentSet).toBe(3);

    s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 60_000 });
    s = sessionReducer(s, { type: 'ADJUST_ACTUALS', patch: { reps: 10 }, nowMs: 61_000 });
    // Set 3 stopped 5s in.
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 60_000 + 5_000 });
    expect(s.perExercise.a.outcome).toBe('done');
    expect(s.perExercise.a.setsDone).toBe(3);
    expect(actualsForExercise(s, 'a')).toEqual({
      actualSets: 3,
      actualReps: 10,
      actualDurationSeconds: 45
    });
  });

  it('keeps reps entered on an earlier set when later sets are not adjusted', () => {
    let s = startSession(
      'd',
      [ex('a', 'PLANNED', { sets: 2, reps: '10', durationSeconds: 30 })],
      1000
    );
    s = sessionReducer(s, { type: 'ADJUST_ACTUALS', patch: { reps: 11 }, nowMs: 1500 });
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 1000 + 5_000 });
    expect(s.perExercise.a.actualReps).toBeUndefined();
    expect(s.perExercise.a.enteredReps).toBe(11);
    s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 20_000 });
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 20_000 + 30_000 });
    expect(actualsForExercise(s, 'a').actualReps).toBe(11);
    expect(actualsForExercise(s, 'a').actualSets).toBe(2);
    expect(actualsForExercise(s, 'a').actualDurationSeconds).toBe(35);
  });

  it('pauses and resumes a timed-set countdown without counting paused time', () => {
    const s0 = startSession('d', [ex('a', 'PLANNED', { sets: 2, durationSeconds: 30 })], 1000);
    const paused = sessionReducer(s0, { type: 'PAUSE', nowMs: 11_000 });
    expect(paused.pausedRemainingMs).toBe(20_000);
    expect(remainingMs(paused, 99_000)).toBe(20_000);
    const resumed = sessionReducer(paused, { type: 'RESUME', nowMs: 50_000 });
    expect(resumed.durationEndsAtMs).toBe(70_000);
    const done = sessionReducer(resumed, { type: 'COMPLETE_SET', nowMs: 70_000 });
    expect(done.perExercise.a.actualDurationSeconds).toBe(30);
    expect(done.phase).toBe('rest');
  });
});

describe('session weight', () => {
  const last = { exerciseId: 'bench', date: '2026-12-07', weight: 145, reps: 8, sets: 3 };

  function bench(presc: Partial<ScheduledExercise> = {}) {
    return startSession('d', [ex('a', 'PLANNED', { exerciseId: 'bench', sets: 1, reps: '10', ...presc })], 1000);
  }

  function complete(state: WorkoutSessionState) {
    return actualsForExercise(sessionReducer(state, { type: 'COMPLETE_SET', nowMs: 2000 }), 'a');
  }

  describe('prefill', () => {
    const planned = (weight: number | null) => toMeta(ex('a', 'PLANNED', { sets: 3, weight }));
    const untouched = { setsDone: 0 };

    it('uses the plan when it is higher than last time', () => {
      expect(sessionWeight(untouched, planned(155), last)).toBe(155);
    });

    it('uses last time when it is higher than the plan', () => {
      expect(sessionWeight(untouched, planned(135), last)).toBe(145);
    });

    it('uses the plan when there is no last weight', () => {
      expect(sessionWeight(untouched, planned(135), null)).toBe(135);
    });

    it('uses last time when there is no planned weight', () => {
      expect(sessionWeight(untouched, planned(null), last)).toBe(145);
    });

    it('is null when there is neither', () => {
      expect(sessionWeight(untouched, planned(null), null)).toBeNull();
    });

    it('lets this session win, even below both or at zero', () => {
      expect(sessionWeight({ setsDone: 0, actualWeight: 100 }, planned(135), last)).toBe(100);
      expect(sessionWeight({ setsDone: 0, actualWeight: 0 }, planned(135), last)).toBe(0);
    });
  });

  it('reads the decimal strings the API sends as numbers', () => {
    const fromApi = { weight: '135', distance: '3.1' } as unknown as Partial<ScheduledExercise>;
    const meta = toMeta(ex('a', 'PLANNED', { sets: 3, ...fromApi }));
    expect(meta.weight).toBe(135);
    expect(meta.distance).toBe(3.1);
    expect(complete(bench(fromApi)).actualWeight).toBe(135);
  });

  it('saves the planned weight when the stepper was not touched', () => {
    expect(complete(bench({ weight: 135 })).actualWeight).toBe(135);
  });

  it('saves the prefilled weight from last time', () => {
    const s = sessionReducer(bench({ weight: 135 }), { type: 'LAST_LIFTS_LOADED', lifts: [last] });
    expect(lastLiftFor(s, s.plan.a)).toEqual(last);
    expect(complete(s).actualWeight).toBe(145);
  });

  it('saves the planned weight when it is higher than last time', () => {
    const s = sessionReducer(bench({ weight: 155 }), { type: 'LAST_LIFTS_LOADED', lifts: [last] });
    expect(complete(s).actualWeight).toBe(155);
  });

  it('saves an adjusted weight over last time', () => {
    let s = sessionReducer(bench({ weight: 135 }), { type: 'LAST_LIFTS_LOADED', lifts: [last] });
    s = sessionReducer(s, { type: 'ADJUST_ACTUALS', patch: { weight: 150 }, nowMs: 1500 });
    expect(complete(s).actualWeight).toBe(150);
  });

  it('keeps the weight of a finished set when last time loads late', () => {
    let s = sessionReducer(bench({ sets: 2, weight: 135 }), { type: 'COMPLETE_SET', nowMs: 2000 });
    s = sessionReducer(s, { type: 'LAST_LIFTS_LOADED', lifts: [last] });
    s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 2500 });
    expect(complete(s).actualWeight).toBe(135);
  });

  it('does not log the placeholder zero when nobody set a weight', () => {
    expect(complete(bench()).actualWeight).toBeUndefined();
  });

  it('logs weight for timed sets that show the weight stepper', () => {
    const s = bench({ reps: null, durationSeconds: 30, weight: 50 });
    expect(showsWeightStepper(s.plan.a)).toBe(true);
    expect(complete(s).actualWeight).toBe(50);
  });

  it('never logs weight for exercises without a weight stepper', () => {
    for (const presc of [
      { sets: null, reps: null, durationSeconds: 60, weight: 50 },
      { sets: null, reps: null, distance: 2, weight: 50 },
      { sets: 3, reps: null, durationSeconds: 30 }
    ]) {
      const s = sessionReducer(bench(presc), { type: 'LAST_LIFTS_LOADED', lifts: [last] });
      expect(showsWeightStepper(s.plan.a)).toBe(false);
      expect(complete(s).actualWeight).toBeUndefined();
    }
  });

  describe('during rest', () => {
    const adjust = (s: WorkoutSessionState, weight: number) =>
      sessionReducer(s, { type: 'ADJUST_ACTUALS', patch: { weight }, nowMs: 2500 });
    const weightNow = (s: WorkoutSessionState, id: string) =>
      sessionWeight(s.perExercise[id], s.plan[id], lastLiftFor(s, s.plan[id]));

    function twoExercises(second: Partial<ScheduledExercise> = {}) {
      let s = startSession(
        'd',
        [
          ex('a', 'PLANNED', { exerciseId: 'bench', sets: 1, reps: '10', weight: 135 }),
          ex('b', 'PLANNED', { exerciseId: 'row', sets: 2, reps: '10', ...second })
        ],
        1000
      );
      s = sessionReducer(s, { type: 'LAST_LIFTS_LOADED', lifts: [last] });
      return sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 });
    }

    it('sets the upcoming exercise between exercises, and it carries into the exercise', () => {
      let s = twoExercises({ weight: 60 });
      expect(s.phase).toBe('rest');
      expect(weightNow(s, 'b')).toBe(60);
      s = adjust(s, 65);
      expect(s.perExercise.b.actualWeight).toBe(65);
      // The finished exercise keeps what it logged.
      expect(s.perExercise.a.actualWeight).toBe(145);
      s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 3000 });
      expect(s.phase).toBe('exercise');
      expect(s.order[s.currentIndex]).toBe('b');
      expect(weightNow(s, 'b')).toBe(65);
      s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 4000 });
      expect(s.perExercise.b.actualWeight).toBe(65);
    });

    it('adds a weight to an exercise that had none', () => {
      let s = twoExercises();
      expect(weightNow(s, 'b')).toBeNull();
      s = adjust(s, 20);
      // Auto-advance after the GO beat goes through the same SKIP_REST.
      expect(shouldAutoAdvanceAfterRest(s)).toBe(true);
      s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 50_000 });
      expect(weightNow(s, 'b')).toBe(20);
      expect(actualsForExercise(sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 51_000 }), 'b').actualWeight).toBe(20);
    });

    it('can set zero', () => {
      let s = adjust(twoExercises({ weight: 60 }), 0);
      s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 3000 });
      expect(weightNow(s, 'b')).toBe(0);
    });

    it('sets the next set of the same exercise between sets', () => {
      let s = sessionReducer(bench({ sets: 3, weight: 135 }), { type: 'COMPLETE_SET', nowMs: 2000 });
      expect(s.phase).toBe('rest');
      expect(s.currentSet).toBe(2);
      expect(weightNow(s, 'a')).toBe(135);
      s = adjust(s, 145);
      s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 3000 });
      expect(s.currentSet).toBe(2);
      expect(weightNow(s, 'a')).toBe(145);
      expect(complete(s).actualWeight).toBe(145);
    });

    it('adds a weight between sets when there was none', () => {
      let s = sessionReducer(bench({ sets: 2 }), { type: 'COMPLETE_SET', nowMs: 2000 });
      expect(weightNow(s, 'a')).toBeNull();
      s = sessionReducer(adjust(s, 25), { type: 'SKIP_REST', nowMs: 3000 });
      expect(weightNow(s, 'a')).toBe(25);
    });
  });

  it('keeps a weight the user set even if the plan becomes duration or distance only', () => {
    for (const presc of [{ durationSeconds: 60 }, { distance: 2 }]) {
      let s = sessionReducer(bench(), { type: 'ADJUST_ACTUALS', patch: { weight: 40 }, nowMs: 1500 });
      s = sessionReducer(s, { type: 'RECONCILE', exercises: [ex('a', 'PLANNED', presc)], nowMs: 1600 });
      expect(complete(s).actualWeight).toBe(40);
    }
  });
});

describe('session reps', () => {
  function start(presc: Partial<ScheduledExercise>) {
    return startSession('d', [ex('a', 'PLANNED', presc)], 1000);
  }

  function completeSet(state: WorkoutSessionState) {
    const next = sessionReducer(state, { type: 'COMPLETE_SET', nowMs: 2000 });
    return sessionReducer(next, { type: 'SKIP_REST', nowMs: 3000 });
  }

  it('saves the reps on screen without pinning later sets of a rep scheme', () => {
    let s = start({ sets: 3, reps: '15/12/10' });
    s = completeSet(s);
    expect(s.currentSet).toBe(2);
    // The card shows actualReps ?? the set's target, so both must stay unset for set 2 to read 12.
    expect(s.perExercise.a.actualReps).toBeUndefined();
    expect(s.perExercise.a.enteredReps).toBeUndefined();
    expect(s.perExercise.a.lastSetReps).toBe(15);
    s = completeSet(s);
    expect(s.perExercise.a.lastSetReps).toBe(12);
    s = completeSet(s);
    expect(actualsForExercise(s, 'a').actualReps).toBe(10);
  });

  it('saves adjusted reps over the planned target', () => {
    let s = start({ sets: 1, reps: '10' });
    s = sessionReducer(s, { type: 'ADJUST_ACTUALS', patch: { reps: 7 }, nowMs: 1500 });
    expect(actualsForExercise(completeSet(s), 'a').actualReps).toBe(7);
  });

  it('does not log reps when none are prescribed or entered', () => {
    expect(actualsForExercise(completeSet(start({ sets: 1 })), 'a').actualReps).toBeUndefined();
  });

  it('does not log reps without a rep stepper', () => {
    for (const presc of [{ sets: 2, durationSeconds: 30 }, { durationSeconds: 60 }, { distance: 2 }]) {
      const s = completeSet(start(presc));
      expect(s.perExercise.a.lastSetReps).toBeUndefined();
      expect(actualsForExercise(s, 'a').actualReps).toBeUndefined();
    }
  });
});

describe('sessionSummary', () => {
  it('counts outcomes and elapsed time', () => {
    let s = startSession('d', [ex('a', 'PLANNED', { sets: 1 }), ex('b', 'PLANNED', { sets: 1 })], 1000);
    s = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 }); // a done, rest before b
    s = sessionReducer(s, { type: 'SKIP_REST', nowMs: 2500 });
    s = sessionReducer(s, { type: 'SKIP_EXERCISE', nowMs: 3000 }); // b skipped -> summary
    const summary = sessionSummary(s, 10_000);
    expect(summary.doneCount).toBe(1);
    expect(summary.skippedCount).toBe(1);
    expect(summary.totalCount).toBe(2);
    expect(summary.elapsedMs).toBe((s.finishedAtMs ?? 0) - 1000);
  });
});

describe('persistence', () => {
  function makeStorage() {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
      get length() {
        return map.size;
      },
      key: (i: number) => [...map.keys()][i] ?? null
    };
  }

  let sample: WorkoutSessionState;
  let otherDay: WorkoutSessionState;

  beforeAll(() => {
    (globalThis as unknown as { window: unknown }).window = { localStorage: makeStorage() };
    sample = startSession('2026-07-20', [ex('a', 'PLANNED', { sets: 2, reps: '10' })], 1000);
    otherDay = startSession('2026-07-21', [ex('b', 'PLANNED', { sets: 1 })], 1000);
  });

  afterAll(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('round-trips a session and keeps days isolated', () => {
    saveSession(sample);
    saveSession(otherDay);
    expect(loadSession('2026-07-20')).toEqual(sample);
    expect(loadSession('2026-07-21')).toEqual(otherDay);
    expect(hasStoredSessionForDate('2026-07-20')).toBe(true);
  });

  it('rejects a mismatched version', () => {
    const storage = (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage;
    storage.setItem(
      `${SESSION_STORAGE_KEY}:2026-07-20`,
      JSON.stringify({ ...sample, version: 99 })
    );
    expect(loadSession('2026-07-20')).toBeNull();
  });

  it('clears one date without wiping another', () => {
    saveSession(sample);
    saveSession(otherDay);
    clearSession('2026-07-20');
    expect(loadSession('2026-07-20')).toBeNull();
    expect(loadSession('2026-07-21')).toEqual(otherDay);
  });

  it('reads the legacy single-slot key when the date matches', () => {
    clearSession();
    const storage = (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage;
    storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(sample));
    expect(loadSession('2026-07-20')).toEqual(sample);
    expect(loadSession('2026-07-21')).toBeNull();
  });

  it('round-trips session prefs and clamps rest to the 15s step', () => {
    saveSessionPrefs({ sound: false, restSetSec: 60, restExerciseSec: 30 });
    expect(loadSessionPrefs()).toEqual({ sound: false, restSetSec: 60, restExerciseSec: 30 });

    const storage = (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage;
    storage.setItem(
      SESSION_PREFS_KEY,
      JSON.stringify({ sound: true, restSetSec: 22, restExerciseSec: 400 })
    );
    expect(loadSessionPrefs()).toEqual({ sound: true, restSetSec: 15, restExerciseSec: 300 });
  });

  it('ignores malformed prefs', () => {
    const storage = (globalThis as unknown as { window: { localStorage: Storage } }).window.localStorage;
    storage.setItem(SESSION_PREFS_KEY, '{not-json');
    expect(loadSessionPrefs()).toEqual({});
  });
});

describe('empty plan', () => {
  it('starts in summary with an empty order', () => {
    const s = startSession('2026-07-20', [], 1000);
    expect(s.phase).toBe('summary');
    expect(s.order).toEqual([]);
  });
});

describe('MARK_SYNCED', () => {
  it('records outcomes so remounts will not re-toggle skip', () => {
    let s = startSession('d', [ex('a', 'PLANNED', { sets: 1 })], 1000);
    s = sessionReducer(s, { type: 'SKIP_EXERCISE', nowMs: 2000 });
    s = sessionReducer(s, { type: 'MARK_SYNCED', id: 'a', outcome: 'skipped' });
    expect(s.syncedOutcomes.a).toBe('skipped');
  });
});

describe('SET_SOUND', () => {
  it('toggles the session sound setting', () => {
    let s = startSession('d', [ex('a', 'PLANNED', { sets: 1 })], 1000);
    expect(s.settings.sound).toBe(true);
    s = sessionReducer(s, { type: 'SET_SOUND', sound: false });
    expect(s.settings.sound).toBe(false);
    expect(s.phase).toBe('exercise');
    s = sessionReducer(s, { type: 'SET_SOUND', sound: true });
    expect(s.settings.sound).toBe(true);
  });
});

describe('startSession settings', () => {
  it('seeds sound and rest intervals from prefs', () => {
    const s = startSession('d', [ex('a', 'PLANNED', { sets: 2 })], 1000, {
      sound: false,
      restSetSec: 60,
      restExerciseSec: 60
    });
    expect(s.settings.sound).toBe(false);
    expect(s.settings.restSetSec).toBe(60);
    expect(s.settings.restExerciseSec).toBe(60);
    const rested = sessionReducer(s, { type: 'COMPLETE_SET', nowMs: 2000 });
    expect(rested.restEndsAtMs).toBe(2000 + 60_000);
  });
});
