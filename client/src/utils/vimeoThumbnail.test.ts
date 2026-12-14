import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const STILL = 'https://i.vimeocdn.com/video/1_295x166';
const LINK = 'https://vimeo.com/76979871';
const fetchMock = vi.fn();
const stored = new Map<string, string>();

/** A fresh copy of the module, as after a page reload. */
async function load() {
  vi.resetModules();
  return (await import('./vimeoThumbnail')).resolveVimeoThumbnail;
}

beforeEach(() => {
  stored.clear();
  fetchMock.mockReset().mockImplementation(async () => Response.json({ thumbnail_url: STILL }));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value)
  });
});
afterEach(() => vi.unstubAllGlobals());

it('asks Vimeo once per video and remembers the answer for the session', async () => {
  const resolve = await load();
  expect(await Promise.all([resolve(LINK), resolve(LINK)])).toEqual([STILL, STILL]);
  expect(await (await load())(LINK)).toBe(STILL);
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(fetchMock).toHaveBeenCalledWith(`https://vimeo.com/api/oembed.json?url=${encodeURIComponent(LINK)}`);
});

it('has no still for a private video or an odd answer, and tries again after a network error', async () => {
  const resolve = await load();
  fetchMock.mockResolvedValueOnce(new Response('', { status: 403 }));
  expect(await resolve(LINK)).toBeNull();
  fetchMock.mockResolvedValueOnce(Response.json({ thumbnail_url: 'javascript:alert(1)' }));
  expect(await resolve('https://vimeo.com/2')).toBeNull();
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  expect(await resolve('https://vimeo.com/3')).toBeNull();
  expect(await resolve('https://vimeo.com/3')).toBe(STILL);
});

it('never asks about other links', async () => {
  expect(await (await load())('https://youtu.be/dQw4w9WgXcQ')).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});
