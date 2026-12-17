import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type Ref } from 'react';
import { clsx } from 'clsx';
import { Minus, Plus } from 'lucide-react';
import { parseRestWeight, REST_WEIGHT_STEP } from './restWeight';

/**
 * Weight for the next set or exercise, editable while resting. Writes go to the same
 * session state the exercise card reads, so the change is already there when rest ends.
 * Collapsed it is a tappable "135 lb" pill (or "+ Add weight" with none yet); tapping
 * reveals the stepper. Revealing writes nothing.
 */
export function SessionRestWeight({
  name,
  weight,
  go,
  compact,
  onWeightChange
}: {
  name: string;
  /** sessionWeight(...) for the upcoming exercise. Null when nobody has set one. */
  weight: number | null;
  go: boolean;
  compact: boolean;
  onWeightChange: (weight: number) => void;
}) {
  const [open, setOpen] = useState(false);
  // Text being typed. Null when the field is not focused, so ticks never overwrite it.
  const [draft, setDraft] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const focusOnReveal = useRef(false);
  const cancelled = useRef(false);

  // Latest values for the unmount flush below, without re-running it every tick.
  const latest = useRef({ draft, weight, onWeightChange });
  useEffect(() => {
    latest.current = { draft, weight, onWeightChange };
  });

  // Rest can end (auto-advance, Skip) while the field is focused; keep what was typed.
  useEffect(
    () => () => {
      const pending = latest.current;
      if (!cancelled.current) commitWeight(pending.draft, pending.weight, pending.onWeightChange);
    },
    []
  );

  useEffect(() => {
    if (!open || !focusOnReveal.current) return;
    focusOnReveal.current = false;
    inputRef.current?.focus();
  }, [open]);

  return (
    <SessionRestWeightView
      name={name}
      weight={weight}
      revealed={open}
      draft={draft}
      go={go}
      compact={compact}
      inputRef={inputRef}
      onReveal={() => {
        // Only Add weight opens the keyboard; the weight pill just shows the stepper.
        focusOnReveal.current = weight == null;
        setOpen(true);
      }}
      onWeightChange={onWeightChange}
      onFocus={(input) => {
        cancelled.current = false;
        setDraft(String(weight ?? 0));
        input.select();
        // Give the phone keyboard time to open, then keep the field above it.
        window.setTimeout(() => {
          if (document.activeElement === input) input.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        }, 300);
      }}
      onDraftChange={setDraft}
      onBlur={() => {
        if (!cancelled.current) commitWeight(draft, weight, onWeightChange);
        cancelled.current = false;
        setDraft(null);
      }}
      onCancel={() => {
        cancelled.current = true;
        inputRef.current?.blur();
      }}
    />
  );
}

/** Stateless markup for {@link SessionRestWeight}. */
export function SessionRestWeightView({
  name,
  weight,
  revealed,
  draft,
  go,
  compact,
  inputRef,
  onReveal,
  onWeightChange,
  onFocus,
  onDraftChange,
  onBlur,
  onCancel
}: {
  name: string;
  weight: number | null;
  revealed: boolean;
  draft: string | null;
  go: boolean;
  compact: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onReveal: () => void;
  onWeightChange: (weight: number) => void;
  onFocus: (input: HTMLInputElement) => void;
  onDraftChange: (draft: string) => void;
  onBlur: () => void;
  onCancel: () => void;
}) {
  const buttonClass = clsx(
    'grid shrink-0 place-items-center rounded-full text-white disabled:opacity-40',
    compact ? 'h-10 w-10' : 'h-11 w-11',
    go ? 'bg-white/20 active:bg-white/30' : 'bg-white/10 active:bg-white/20'
  );

  if (weight == null && !revealed) {
    return (
      <button
        type="button"
        data-testid="rest-weight-add"
        className={clsx(
          'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold text-white',
          compact ? 'h-10' : 'h-11',
          go ? 'bg-white/20 active:bg-white/30' : 'bg-white/10 active:bg-white/20'
        )}
        onClick={onReveal}
      >
        <Plus className="h-4 w-4" />
        Add weight
      </button>
    );
  }

  if (weight != null && !revealed) {
    return (
      <button
        type="button"
        data-testid="rest-weight-pill"
        aria-label={`Change weight for ${name}, ${weight} ${weight === 1 ? 'pound' : 'pounds'}`}
        className={clsx(
          'inline-flex shrink-0 items-center justify-center rounded-full px-5 font-bold tabular-nums text-white',
          compact ? 'h-10 text-lg' : 'h-11 text-xl',
          go ? 'bg-white/20 active:bg-white/30' : 'bg-white/10 active:bg-white/20'
        )}
        onClick={onReveal}
      >
        {weight}
        <span className={clsx('ml-1 text-sm font-medium', go ? 'text-white/80' : 'text-white/50')}>lb</span>
      </button>
    );
  }

  const value = weight ?? 0;
  const text = draft ?? String(value);
  return (
    <div data-testid="rest-weight" className="inline-flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        aria-label="Decrease weight"
        className={buttonClass}
        disabled={value <= 0}
        onClick={() => onWeightChange(Math.max(0, value - REST_WEIGHT_STEP))}
      >
        <Minus className="h-5 w-5" />
      </button>
      <label className="flex items-baseline">
        <input
          ref={inputRef}
          type="text"
          inputMode="decimal"
          enterKeyHint="done"
          autoComplete="off"
          aria-label={`Weight for ${name}, in pounds`}
          className={clsx(
            'min-w-[2ch] max-w-[7ch] rounded-lg bg-transparent px-0.5 text-center font-bold tabular-nums text-white outline-none focus:bg-white/10',
            compact ? 'text-xl' : 'text-2xl'
          )}
          // Hugs the number so the stepper stays centred; grows as digits are typed.
          style={{ width: `calc(${Math.max(1, text.length)}ch + 0.25rem)` }}
          value={text}
          onFocus={(event) => onFocus(event.currentTarget)}
          onChange={(event: ChangeEvent<HTMLInputElement>) => onDraftChange(event.target.value)}
          onBlur={onBlur}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            else if (event.key === 'Escape') onCancel();
          }}
        />
        <span className={clsx('ml-0.5 text-sm font-medium', go ? 'text-white/80' : 'text-white/50')}>lb</span>
      </label>
      <button
        type="button"
        aria-label="Increase weight"
        className={buttonClass}
        onClick={() => onWeightChange(value + REST_WEIGHT_STEP)}
      >
        <Plus className="h-5 w-5" />
      </button>
    </div>
  );
}

/** Writes typed text as the weight when it parses and differs from what is shown. */
function commitWeight(text: string | null, weight: number | null, onWeightChange: (weight: number) => void) {
  if (text == null) return;
  const next = parseRestWeight(text);
  if (next != null && next !== (weight ?? 0)) onWeightChange(next);
}
