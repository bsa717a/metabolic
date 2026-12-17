/**
 * Full-bleed in-workout shell.
 * viewport-fit=cover is set in index.html; these utilities consume the
 * safe-area variables from index.css so the Dynamic Island and home indicator
 * stay clear of the header, timer, and bottom actions.
 */
export const workoutSessionFrameClass =
  'flex min-h-dvh flex-col pl-[max(1.25rem,var(--safe-area-left))] pr-[max(1.25rem,var(--safe-area-right))] pt-[calc(1.25rem+var(--safe-area-top))] pb-[calc(1.5rem+var(--safe-area-bottom))]';

/** Sticks below the status bar / Dynamic Island if the session page scrolls. */
export const workoutSessionHeaderClass =
  'sticky top-[var(--safe-area-top)] z-40 flex items-start gap-3';

/** Large emerald action. Height stays flexible; width stays off the grip edges. */
export const workoutSessionPrimaryButtonClass =
  'relative z-40 mx-auto flex w-[75%] max-w-[75%] flex-1 items-center justify-center rounded-3xl px-4 py-8 text-3xl font-bold shadow-lg sm:min-h-[16rem] sm:text-4xl';

/** The same action when a demo shares the screen: shorter, still growing into spare height. */
export const workoutSessionCompactPrimaryButtonClass =
  'relative z-40 mx-auto flex min-h-[4.5rem] w-[75%] max-w-[75%] flex-1 items-center justify-center rounded-3xl px-4 py-5 text-3xl font-bold shadow-lg sm:min-h-[8rem] sm:text-4xl';
