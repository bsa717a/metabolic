import { useEffect, useState, type RefObject } from 'react';

const canObserve = () => typeof IntersectionObserver !== 'undefined';

/** True while the element is on screen or about to be. Always true when not `enabled`. */
export function useNearViewport(ref: RefObject<HTMLElement | null>, enabled = true) {
  const [near, setNear] = useState(() => !canObserve());

  useEffect(() => {
    if (!enabled || !ref.current || !canObserve()) return;
    const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)?.isIntersecting ?? false), {
      rootMargin: '200px 0px'
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, enabled]);

  return near || !enabled;
}
