import type { ReactNode } from 'react';
import { Minus, Pause, Play, Plus, SkipForward } from 'lucide-react';
import { clsx } from 'clsx';
import { formatPlan } from '../../../utils/exerciseFormat';
import { formatDuration } from '../../../utils/duration';
import { repsForSet, repSchemeParts } from '../../../utils/repSchemes';
import {
  REST_STEP_SEC,
  hasSets,
  hasWorkDuration,
  sessionWeight,
  showsWeightStepper,
  totalSets,
  type PerExerciseState,
  type SessionExerciseMeta
} from '../../../utils/workoutSession';
import type { LastExerciseLift } from '../../../types';
import { timerCueKind } from './format';
import { SessionRepScheme } from './SessionRepScheme';
import { useRestDemo } from '../../../utils/restDemo';
import { SessionRestDemo } from './SessionRestDemo';
import { SessionRestWeight } from './SessionRestWeight';
import { SessionTimerClock } from './SessionTimerCue';
import {
  workoutSessionCompactPrimaryButtonClass,
  workoutSessionPrimaryButtonClass
} from './workoutSessionChrome';

/** Between-set / between-exercise rest with an up-next preview. */
export function SessionRestTimer({
  remainingMs,
  restIntervalSec,
  upNext,
  upNextIsSameExercise,
  currentSet,
  paused,
  upNextPer,
  upNextLastLift = null,
  onWeightChange,
  onSkip,
  onAdjustRest,
  onPause,
  onResume
}: {
  remainingMs: number;
  /** Current default for this kind of rest (set vs between-exercise), shown so ±15 is clear. */
  restIntervalSec: number;
  upNext: SessionExerciseMeta | null;
  upNextIsSameExercise: boolean;
  currentSet: number;
  paused: boolean;
  /** Session state of the upcoming exercise, for the weight it will start at. */
  upNextPer?: PerExerciseState;
  upNextLastLift?: LastExerciseLift | null;
  /** Sets the upcoming exercise's weight. Without it the weight is not editable here. */
  onWeightChange?: (weight: number) => void;
  onSkip: () => void;
  onAdjustRest: (delta: 1 | -1) => void;
  onPause: () => void;
  onResume: () => void;
}) {
  const over = remainingMs <= 0 && !paused;
  const cue = timerCueKind(remainingMs, paused);
  const go = cue === 'go';
  // Mirrors shouldAutoAdvanceAfterRest: only a new timed exercise waits for Start.
  const autoAdvance = upNextIsSameExercise || (upNext != null && !hasWorkDuration(upNext));
  const { media, demo, onFail } = useRestDemo(upNext);
  // With a demo, the clock, button and controls tighten so the screen still fits a small phone.
  const compact = Boolean(upNext && demo);

  const pauseButton = (
    <button
      type="button"
      className={clsx(
        'flex shrink-0 items-center justify-center gap-2 font-semibold text-white',
        compact
          ? 'rounded-2xl bg-white/10 py-3 text-sm active:bg-white/20'
          : 'mx-auto rounded-full bg-white/10 px-5 py-2.5 text-sm active:bg-white/20'
      )}
      onClick={paused ? onResume : onPause}
    >
      {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
      {paused ? 'Resume' : 'Pause'}
    </button>
  );
  const adjustButton = (delta: 1 | -1) => (
    <button
      type="button"
      className="flex items-center justify-center gap-2 rounded-2xl bg-white/5 py-3 text-sm font-semibold text-white/70 active:bg-white/10"
      onClick={() => onAdjustRest(delta)}
    >
      {delta < 0 ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
      {REST_STEP_SEC}s
    </button>
  );

  return (
    <div className={clsx('flex min-h-0 flex-1 flex-col text-center', compact ? 'gap-3' : 'gap-4')}>
      <div className={clsx('shrink-0', compact ? 'pt-0' : 'pt-2')}>
        <p
          className={clsx(
            'font-semibold uppercase tracking-widest',
            compact ? 'text-xs' : 'text-sm',
            go ? 'text-white' : 'text-emerald-300'
          )}
        >
          {over ? 'Rest complete' : paused ? 'Rest paused' : 'Rest'}
        </p>
        <div className={compact ? 'mt-1' : 'mt-2'}>
          <SessionTimerClock
            remainingMs={remainingMs}
            paused={paused}
            goLabel="GO"
            size={compact ? 'duration' : 'rest'}
          />
        </div>
        <p className={clsx(compact ? 'mt-1 text-xs' : 'mt-2 text-sm', go ? 'text-white/80' : 'text-white/45')}>
          {upNextIsSameExercise ? 'Between sets' : 'Between exercises'}: {restIntervalSec}s
        </p>
      </div>

      {upNext && (
        <NextSetCard
          meta={upNext}
          currentSet={currentSet}
          sameExercise={upNextIsSameExercise}
          go={go}
          weight={
            onWeightChange && showsWeightStepper(upNext)
              ? {
                  value: sessionWeight(upNextPer ?? { setsDone: 0 }, upNext, upNextLastLift),
                  onChange: onWeightChange
                }
              : null
          }
          demo={
            demo && <SessionRestDemo name={upNext.name} media={media} demo={demo} onFail={onFail} />
          }
        />
      )}

      {/* Rest moves on by itself after the GO beat, except before a new timed exercise. */}
      {(!over || !autoAdvance) && (
        <button
          type="button"
          className={clsx(
            compact
              ? workoutSessionCompactPrimaryButtonClass
              : [workoutSessionPrimaryButtonClass, 'min-h-[12rem]'],
            go
              ? 'bg-slate-950 text-white active:bg-slate-900'
              : 'bg-emerald-500 text-white active:bg-emerald-600'
          )}
          onClick={onSkip}
        >
          {over ? 'Start' : 'Skip rest'}
        </button>
      )}
      {over && autoAdvance && (
        <p className="relative z-40 flex flex-1 items-center justify-center text-lg font-semibold text-white">
          {upNextIsSameExercise ? 'Starting next set…' : 'Starting next exercise…'}
        </p>
      )}

      {!over && (
        <>
          {compact ? (
            <div className="grid shrink-0 grid-cols-3 gap-3">
              {adjustButton(-1)}
              {pauseButton}
              {adjustButton(1)}
            </div>
          ) : (
            <>
              {pauseButton}
              <div className="grid shrink-0 grid-cols-2 gap-3">
                {adjustButton(-1)}
                {adjustButton(1)}
              </div>
            </>
          )}
          <p className="flex shrink-0 items-center justify-center gap-1 text-xs text-white/40">
            <SkipForward className="h-3 w-3" />
            {upNextIsSameExercise
              ? `±${REST_STEP_SEC}s adjusts rest · next set starts automatically`
              : autoAdvance
                ? `±${REST_STEP_SEC}s adjusts rest · next exercise starts automatically`
                : `±${REST_STEP_SEC}s adjusts this rest and future ones`}
          </p>
        </>
      )}
    </div>
  );
}

function NextSetCard({
  meta,
  currentSet,
  sameExercise,
  go,
  weight,
  demo
}: {
  meta: SessionExerciseMeta;
  currentSet: number;
  sameExercise: boolean;
  go: boolean;
  /**
   * Editable weight, only when the exercise card will show one too. Null keeps the
   * plain readout of the planned weight.
   */
  weight: { value: number | null; onChange: (weight: number) => void } | null;
  /** Looping demo of this exercise, shown on top. Makes the card tighter to leave it room. */
  demo?: ReactNode;
}) {
  const setBased = hasSets(meta);
  const total = totalSets(meta);
  const nextReps = repsForSet(meta.reps, currentSet);
  const descending = repSchemeParts(meta.reps).length > 1;
  const durationLabel = hasWorkDuration(meta) ? formatDuration(meta.durationSeconds) : '';
  const weightControl = weight && (
    <SessionRestWeight
      key={`${meta.id}:${currentSet}`}
      name={meta.name}
      weight={weight.value}
      go={go}
      compact={Boolean(demo)}
      onWeightChange={weight.onChange}
    />
  );

  return (
    <div className={clsx('mx-auto w-full max-w-sm shrink-0 rounded-2xl bg-white/5', demo ? 'p-3' : 'p-4')}>
      {/* The weight row is taller than the text it replaces; give it the room back here. */}
      {demo && <div className={weightControl ? 'mb-2' : 'mb-3'}>{demo}</div>}
      <p className={clsx('text-xs font-semibold uppercase tracking-wide', go ? 'text-white/70' : 'text-white/50')}>
        {sameExercise ? 'Next set' : 'Up next'}
      </p>
      <p className={clsx('font-semibold text-white', demo ? 'mt-0.5 text-xl' : 'mt-1 text-2xl')}>{meta.name}</p>
      {setBased && (
        <p className={clsx('font-bold tabular-nums text-white', demo ? 'mt-1 text-2xl' : 'mt-2 text-3xl')}>
          Set {currentSet} of {total}
        </p>
      )}
      {descending ? (
        <div className="mt-3">
          <SessionRepScheme reps={meta.reps} currentSet={currentSet} go={go} />
          {weightControl ? (
            <div className="mt-1 flex items-center justify-center gap-3">
              <p className={clsx('text-xs font-medium uppercase tracking-wide', go ? 'text-white/70' : 'text-white/45')}>
                reps{durationLabel ? ` · ${durationLabel}` : ''}
              </p>
              {weightControl}
            </div>
          ) : (
            <p className={clsx('mt-1 text-xs font-medium uppercase tracking-wide', go ? 'text-white/70' : 'text-white/45')}>
              reps{durationLabel ? ` · ${durationLabel}` : ''}
            </p>
          )}
        </div>
      ) : setBased && nextReps > 0 && weightControl ? (
        // Reps and the weight editor share a row, where "· 135 lb" used to be.
        <div
          className={clsx('flex flex-wrap items-center justify-center gap-x-3 gap-y-1', demo ? 'mt-0.5' : 'mt-1')}
        >
          <p className={clsx('text-lg font-medium', go ? 'text-white/85' : 'text-white/70')}>
            {nextReps} reps
            {durationLabel ? ` · ${durationLabel}` : ''}
          </p>
          {weightControl}
        </div>
      ) : setBased && nextReps > 0 ? (
        <p className={clsx('mt-1 text-lg font-medium', go ? 'text-white/85' : 'text-white/70')}>
          {nextReps} reps
          {durationLabel ? ` · ${durationLabel}` : ''}
          {meta.weight != null ? ` · ${meta.weight} lb` : ''}
        </p>
      ) : (
        <p className={clsx('mt-1 text-base', go ? 'text-white/80' : 'text-white/60')}>
          {/* The editor below shows the weight, so the plan line leaves it out. */}
          {formatPlan(weightControl ? { ...meta, weight: null } : meta)}
        </p>
      )}
      {weightControl && !descending && !(setBased && nextReps > 0) && (
        <div className="mt-2 flex justify-center">{weightControl}</div>
      )}
      {!weightControl && descending && meta.weight != null && (
        <p className={clsx('mt-2 text-sm font-medium', go ? 'text-white/80' : 'text-white/55')}>
          {meta.weight} lb
        </p>
      )}
    </div>
  );
}
