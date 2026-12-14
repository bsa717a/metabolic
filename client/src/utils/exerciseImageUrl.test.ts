import { expect, it } from 'vitest';
import { isGifUrl, isPosterUrl } from './exerciseImageUrl';

const stored = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/test/o/${encodeURIComponent(path)}?alt=media&token=t`;

it('tells video posters, GIFs and other images apart', () => {
  const poster = stored('exercise-images/bench/poster-1b4e28ba.jpg');
  const gif = stored('exercise-images/bench/1b4e28ba.gif');
  const photo = stored('exercise-images/bench/1b4e28ba.jpg');
  expect([poster, gif, photo].map(isPosterUrl)).toEqual([true, false, false]);
  expect([poster, gif, photo].map(isGifUrl)).toEqual([false, true, false]);
  expect(isPosterUrl('https://example.com/poster-1.jpg')).toBe(false);
  for (const url of ['https://example.com/%E0%A4%A', 'not a url', '', null, undefined]) {
    expect(isPosterUrl(url)).toBe(false);
    expect(isGifUrl(url)).toBe(false);
  }
});
