import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { parseVideoLink } from './videoLink.js';

describe('parseVideoLink', () => {
  it('reads every supported YouTube form', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com/watch?list=abc&v=dQw4w9WgXcQ&t=10s',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ?si=abc',
      'https://www.youtube.com/shorts/dQw4w9WgXcQ',
      ' https://www.youtube.com/embed/dQw4w9WgXcQ '
    ]) {
      assert.deepEqual(
        parseVideoLink(url),
        {
          provider: 'youtube',
          id: 'dQw4w9WgXcQ',
          embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
          thumbnailUrl: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
        },
        url
      );
    }
  });

  it('reads Vimeo links and keeps the hash unlisted videos need', () => {
    const embed = (url: string) => parseVideoLink(url)?.embedUrl;
    assert.equal(embed('https://vimeo.com/76979871'), 'https://player.vimeo.com/video/76979871');
    assert.equal(embed('https://player.vimeo.com/video/76979871'), 'https://player.vimeo.com/video/76979871');
    assert.equal(embed('https://vimeo.com/76979871/8272103f6e'), 'https://player.vimeo.com/video/76979871?h=8272103f6e');
    assert.equal(
      embed('https://player.vimeo.com/video/76979871?h=8272103f6e'),
      'https://player.vimeo.com/video/76979871?h=8272103f6e'
    );
  });

  it('rejects other hosts, look-alikes and incomplete links', () => {
    for (const url of [
      null,
      '',
      'not a link',
      'http://youtu.be/dQw4w9WgXcQ',
      'javascript:alert(1)',
      'https://example.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ',
      'https://evil.test/https://youtu.be/dQw4w9WgXcQ',
      'https://youtube.com@evil.test/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch',
      'https://www.youtube.com/@channel',
      'https://youtu.be/short',
      'https://youtu.be/dQw4w9WgXcQ/extra',
      'https://vimeo.com/channels/staffpicks',
      'https://vimeo.com/76979871/"><script>',
      'https://firebasestorage.googleapis.com/v0/b/x/o/exercise-videos%2Fa%2Fhow-to.mp4?alt=media'
    ]) {
      assert.equal(parseVideoLink(url), null, String(url));
    }
  });

  it('matches the client copy', () => {
    const client = path.resolve(__dirname, '../../../client/src/utils/videoLink.ts');
    assert.equal(readFileSync(path.resolve(__dirname, 'videoLink.ts'), 'utf8'), readFileSync(client, 'utf8'));
  });
});
