/** Same step as the Weight stepper on the exercise card. */
export const REST_WEIGHT_STEP = 5;

/**
 * Typed weight → number, or null to put the old value back. Empty, negative or not a
 * number all revert. Rounded to 0.01 so "132.5" survives and float noise does not.
 */
export function parseRestWeight(draft: string): number | null {
  const trimmed = draft.trim().replace(',', '.');
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100) / 100;
}
