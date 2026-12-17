import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Volume2, VolumeX, X } from 'lucide-react';
import { clsx } from 'clsx';
import { todayKey } from '../services/api';
import { useWorkoutSession } from '../hooks/useWorkoutSession';
import { useWakeLock } from '../hooks/useWakeLock';
import { useSessionOrientationLock } from '../hooks/useSessionOrientationLock';
import { primeAudio } from '../utils/sessionCues';
import { clearSession, currentMeta, lastLiftFor, sessionSummary } from '../utils/workoutSession';
import { ExerciseHistoryModal } from '../components/exercise/ExerciseHistoryModal';
import { SessionProgressBar } from '../components/exercise/session/SessionProgressBar';
import { SessionExerciseCard } from '../components/exercise/session/SessionExerciseCard';
import { SessionRestTimer } from '../components/exercise/session/SessionRestTimer';
import { SessionSummary } from '../components/exercise/session/SessionSummary';
import { SkipExerciseConfirmModal } from '../components/exercise/session/SkipExerciseConfirmModal';
import { skipPromptStillCurrent, type SkipPrompt } from '../components/exercise/session/skipPrompt';
import { timerCueKind } from '../components/exercise/session/format';
import {
  workoutSessionFrameClass,
  workoutSessionHeaderClass
} from '../components/exercise/session/workoutSessionChrome';

/** Home after a finished workout. Same path the header and mobile Home tab use. */
export const POST_WORKOUT_HOME_PATH = '/';

export function WorkoutSessionPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const dateParam = searchParams.get('date');
  const date = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : todayKey();

  const session = useWorkoutSession(date);
  const { state, ready, loadError, now, remaining, syncError } = session;
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [historyFor, setHistoryFor] = useState<{ exerciseId: string; name: string } | null>(null);
  const [confirmSkip, setConfirmSkip] = useState<SkipPrompt | null>(null);

  const active = Boolean(state) && state?.phase !== 'summary';
  useWakeLock(active);
  useSessionOrientationLock(active);

  const timerRemaining = remaining ?? 0;
  const timerPaused = state?.pausedRemainingMs != null;
  const hasTimer =
    state != null &&
    ((state.phase === 'rest' && state.restEndsAtMs != null) ||
      (state.phase === 'exercise' && state.durationEndsAtMs != null));
  // Only rest flashes GO. A work countdown at zero says STOP and stays on the dark screen.
  const cueGo =
    state?.phase === 'rest' && hasTimer && timerCueKind(timerRemaining, timerPaused) === 'go';

  // Warn before leaving mid-workout (refresh / close).
  useEffect(() => {
    if (!active) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [active]);

  function leaveToHome() {
    clearSession(date);
    navigate(POST_WORKOUT_HOME_PATH);
  }

  function prime<T extends unknown[]>(fn: (...args: T) => void) {
    return (...args: T) => {
      primeAudio();
      fn(...args);
    };
  }

  if (!ready && !state) {
    return (
      <div className={clsx(workoutSessionFrameClass, 'items-center justify-center bg-slate-950 text-white/70')}>
        Loading workout…
      </div>
    );
  }

  const canResumeOffline = Boolean(state && state.order.length > 0);

  if (loadError && !canResumeOffline) {
    return (
      <div
        className={clsx(
          workoutSessionFrameClass,
          'items-center justify-center gap-4 bg-slate-950 text-center text-white'
        )}
      >
        <p className="text-lg font-semibold">Could not load workout</p>
        <p className="text-sm text-white/60">{loadError}</p>
        <button
          type="button"
          className="rounded-2xl bg-white/10 px-5 py-3 text-sm font-semibold text-white active:bg-white/20"
          onClick={() => navigate(`/exercise?date=${date}`)}
        >
          Back to exercise
        </button>
      </div>
    );
  }

  if (ready && (!state || (state.phase === 'summary' && state.order.length === 0))) {
    return (
      <div
        className={clsx(
          workoutSessionFrameClass,
          'items-center justify-center gap-4 bg-slate-950 text-center text-white'
        )}
      >
        <p className="text-lg font-semibold">No workout to start</p>
        <p className="text-sm text-white/60">There are no planned exercises for this day.</p>
        <button
          type="button"
          className="rounded-2xl bg-white/10 px-5 py-3 text-sm font-semibold text-white active:bg-white/20"
          onClick={() => navigate(`/exercise?date=${date}`)}
        >
          Back to exercise
        </button>
      </div>
    );
  }

  const summaryData = state ? sessionSummary(state, now) : null;
  const meta = state ? currentMeta(state) : null;
  const historyExerciseId = meta?.exerciseId;
  const soundOn = state?.settings.sound ?? true;
  const skipStillCurrent = skipPromptStillCurrent(
    confirmSkip,
    state
      ? {
          phase: state.phase,
          id: state.order[state.currentIndex] ?? null,
          set: state.currentSet,
          phaseStartedAtMs: state.phaseStartedAtMs
        }
      : null
  );

  return (
    <div
      className={clsx(
        workoutSessionFrameClass,
        'text-white',
        cueGo ? 'animate-session-go-flash bg-emerald-500' : 'bg-slate-950'
      )}
    >
      {state && state.phase !== 'summary' && (
        <div className={workoutSessionHeaderClass}>
          <div className="min-w-0 flex-1">
            <SessionProgressBar
              total={state.order.length}
              currentIndex={state.currentIndex}
              completedCount={
                state.order.filter((id) => state.perExercise[id]?.outcome === 'done').length
              }
            />
          </div>
          <button
            type="button"
            aria-label={soundOn ? 'Mute workout cues' : 'Unmute workout cues'}
            aria-pressed={!soundOn}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 active:bg-white/20"
            onClick={() => {
              const next = !soundOn;
              session.setSound(next);
              if (next) primeAudio();
            }}
          >
            {soundOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
          </button>
          <button
            type="button"
            aria-label="End workout"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white/80 active:bg-white/20"
            onClick={() => setConfirmEnd(true)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {loadError && canResumeOffline && (
        <div className="mt-3 rounded-xl bg-amber-500/20 px-3 py-2 text-xs text-amber-200">
          Couldn’t refresh today’s plan ({loadError}). Continuing from your saved session.
        </div>
      )}

      {syncError && (
        <div className="mt-3 rounded-xl bg-amber-500/20 px-3 py-2 text-xs text-amber-200">{syncError}</div>
      )}

      <div className="mt-4 flex min-h-0 flex-1 flex-col">
        {state && state.phase === 'exercise' && meta && (
          <SessionExerciseCard
            meta={meta}
            currentSet={state.currentSet}
            per={state.perExercise[meta.id] ?? { setsDone: 0 }}
            lastLift={lastLiftFor(state, meta)}
            durationRemainingMs={remaining}
            paused={state.pausedRemainingMs != null}
            onCompleteSet={prime(session.completeSet)}
            onAdjust={session.adjustActuals}
            onSkip={() => {
              const id = state.order[state.currentIndex];
              if (!id) return;
              setConfirmSkip({
                id,
                set: state.currentSet,
                phaseStartedAtMs: state.phaseStartedAtMs
              });
            }}
            onShowHistory={
              historyExerciseId
                ? () => setHistoryFor({ exerciseId: historyExerciseId, name: meta.name })
                : undefined
            }
            onPause={session.pause}
            onResume={session.resume}
          />
        )}

        {state && state.phase === 'rest' && (
          <SessionRestTimer
            remainingMs={remaining ?? 0}
            restIntervalSec={
              state.currentSet > 1 ? state.settings.restSetSec : state.settings.restExerciseSec
            }
            upNext={meta}
            upNextIsSameExercise={state.currentSet > 1}
            currentSet={state.currentSet}
            paused={state.pausedRemainingMs != null}
            upNextPer={meta ? state.perExercise[meta.id] : undefined}
            upNextLastLift={meta ? lastLiftFor(state, meta) : null}
            // During rest the session already points at what comes next, so this edits that.
            onWeightChange={(weight) => session.adjustActuals({ weight })}
            onSkip={prime(session.skipRest)}
            onAdjustRest={session.adjustRest}
            onPause={session.pause}
            onResume={session.resume}
          />
        )}

        {state && state.phase === 'summary' && summaryData && (
          <SessionSummary summary={summaryData} onDone={leaveToHome} />
        )}
      </div>

      {historyFor && <ExerciseHistoryModal {...historyFor} onClose={() => setHistoryFor(null)} />}

      <SkipExerciseConfirmModal
        open={skipStillCurrent}
        onKeepGoing={() => setConfirmSkip(null)}
        onConfirm={() => {
          const prompt = confirmSkip;
          setConfirmSkip(null);
          if (prompt && skipStillCurrent) prime(() => session.skipExercise(prompt))();
        }}
      />

      {confirmEnd && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/70 px-6 pt-[max(1.5rem,var(--safe-area-top))] pb-[max(1.5rem,var(--safe-area-bottom))]">
          <div className="w-full max-w-sm rounded-3xl bg-slate-900 p-6 text-center">
            <h3 className="text-lg font-bold text-white">End workout?</h3>
            <p className="mt-1 text-sm text-white/60">
              Completed exercises are already saved. You can restart anytime.
            </p>
            <div className="mt-5 space-y-2">
              <button
                type="button"
                className="w-full rounded-2xl bg-emerald-500 py-3 font-semibold text-white active:bg-emerald-600"
                onClick={() => {
                  session.finish();
                  setConfirmEnd(false);
                }}
              >
                End &amp; see summary
              </button>
              <button
                type="button"
                className="w-full rounded-2xl bg-white/10 py-3 font-semibold text-white active:bg-white/20"
                onClick={() => setConfirmEnd(false)}
              >
                Keep going
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
