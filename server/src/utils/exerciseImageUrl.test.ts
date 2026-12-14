import assert from 'node:assert/strict';
import { it } from 'node:test';
import { isPosterUrl } from './exerciseImageUrl.js';

const stored = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/test/o/${encodeURIComponent(path)}?alt=media&token=t`;

it('isPosterUrl is true only for stored video posters', () => {
  assert.equal(isPosterUrl(stored('exercise-images/bench/poster-1b4e28ba.jpg')), true);
  for (const url of [
    stored('exercise-images/bench/1b4e28ba.jpg'),
    stored('exercise-images/bench/1b4e28ba.gif'),
    stored('exercise-images/poster-bench/1b4e28ba.jpg'),
    'https://example.com/poster-1.jpg',
    'https://example.com/%E0%A4%A',
    'not a url',
    '',
    null,
    undefined
  ]) {
    assert.equal(isPosterUrl(url), false, String(url));
  }
});
