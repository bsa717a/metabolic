export type VideoLink = {
  provider: 'youtube' | 'vimeo';
  id: string;
  embedUrl: string;
  thumbnailUrl?: string;
};

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const YOUTUBE_ID = /^[\w-]{11}$/;
const VIMEO_ID = /^\d+$/;

/**
 * Reads a YouTube or Vimeo https link. Returns null for anything else, including uploaded files.
 * Keep in step with the other copy: client/src/utils/videoLink.ts and server/src/utils/videoLink.ts.
 */
export function parseVideoLink(value?: string | null): VideoLink | null {
  let url: URL;
  try {
    url = new URL((value ?? '').trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;

  const parts = url.pathname.split('/').filter(Boolean);
  let youtubeId: string | null | undefined;
  if (url.hostname === 'youtu.be') {
    youtubeId = parts.length === 1 ? parts[0] : null;
  } else if (YOUTUBE_HOSTS.has(url.hostname)) {
    if (parts[0] === 'watch' && parts.length === 1) youtubeId = url.searchParams.get('v');
    else if ((parts[0] === 'shorts' || parts[0] === 'embed') && parts.length === 2) youtubeId = parts[1];
  }
  if (youtubeId && YOUTUBE_ID.test(youtubeId)) {
    return {
      provider: 'youtube',
      id: youtubeId,
      embedUrl: `https://www.youtube-nocookie.com/embed/${youtubeId}`,
      thumbnailUrl: `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`
    };
  }

  let vimeoId: string | undefined;
  let privacyHash: string | null | undefined;
  if (url.hostname === 'vimeo.com' || url.hostname === 'www.vimeo.com') {
    if (parts.length <= 2) [vimeoId, privacyHash] = parts;
  } else if (url.hostname === 'player.vimeo.com' && parts[0] === 'video' && parts.length === 2) {
    vimeoId = parts[1];
  }
  if (vimeoId && VIMEO_ID.test(vimeoId)) {
    // Unlisted videos only play with their hash: vimeo.com/<id>/<hash> or ?h=<hash>.
    privacyHash ??= url.searchParams.get('h');
    if (privacyHash && !/^[0-9a-z]+$/i.test(privacyHash)) return null;
    return {
      provider: 'vimeo',
      id: vimeoId,
      embedUrl: `https://player.vimeo.com/video/${vimeoId}${privacyHash ? `?h=${privacyHash}` : ''}`
    };
  }
  return null;
}
