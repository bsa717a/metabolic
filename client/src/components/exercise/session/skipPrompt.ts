export type SkipPrompt = {
  id: string;
  set: number;
  phaseStartedAtMs: number;
};

/** True only while the exercise the athlete asked to skip is still the active one. */
export function skipPromptStillCurrent(
  prompt: SkipPrompt | null,
  state: { phase: string; id: string | null; set: number; phaseStartedAtMs: number } | null
): boolean {
  if (!prompt || !state) return false;
  return (
    state.phase === 'exercise' &&
    state.id === prompt.id &&
    state.set === prompt.set &&
    state.phaseStartedAtMs === prompt.phaseStartedAtMs
  );
}
