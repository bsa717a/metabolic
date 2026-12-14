import { useSyncExternalStore } from 'react';

const query = () => (typeof window === 'undefined' ? undefined : window.matchMedia?.('(prefers-reduced-motion: reduce)'));

function subscribe(listener: () => void) {
  const media = query();
  media?.addEventListener('change', listener);
  return () => media?.removeEventListener('change', listener);
}

/** True when the person asked their device for less animation. */
export function usePrefersReducedMotion() {
  return useSyncExternalStore(
    subscribe,
    () => query()?.matches ?? false,
    () => false
  );
}
