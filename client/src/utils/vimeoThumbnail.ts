import { useEffect, useState } from 'react';
import { parseVideoLink } from './videoLink';

const STORAGE_PREFIX = 'vimeo-thumbnail:';
/** One lookup per video, shared by every thumbnail on the page. */
const lookups = new Map<string, Promise<string | null>>();

function remembered(key: string) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Storage can be full or blocked. The Map still has it.
  }
}

/** A still for a Vimeo link, or null when Vimeo has none to share. Never throws. */
export function resolveVimeoThumbnail(url: string): Promise<string | null> {
  const link = parseVideoLink(url);
  if (link?.provider !== 'vimeo') return Promise.resolve(null);

  const key = STORAGE_PREFIX + link.embedUrl;
  const known = lookups.get(key);
  if (known) return known;

  const lookup = (async () => {
    const saved = remembered(key);
    if (saved) return saved;
    const response = await fetch(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url.trim())}`);
    if (!response.ok) return null;
    const still = ((await response.json()) as { thumbnail_url?: unknown }).thumbnail_url;
    if (typeof still !== 'string' || !still.startsWith('https://')) return null;
    remember(key, still);
    return still;
  })().catch(() => {
    // Most likely offline. Ask again next time.
    lookups.delete(key);
    return null;
  });
  lookups.set(key, lookup);
  return lookup;
}

/** The still for a Vimeo link. Asks Vimeo only while `enabled`. */
export function useVimeoThumbnail(url: string | null, enabled: boolean): string | null {
  const [found, setFound] = useState<{ url: string; still: string | null } | null>(null);
  const isVimeo = parseVideoLink(url)?.provider === 'vimeo';

  useEffect(() => {
    if (!url || !isVimeo || !enabled) return;
    let current = true;
    void resolveVimeoThumbnail(url).then((still) => {
      if (current) setFound({ url, still });
    });
    return () => {
      current = false;
    };
  }, [url, isVimeo, enabled]);

  return found?.url === url ? found.still : null;
}
