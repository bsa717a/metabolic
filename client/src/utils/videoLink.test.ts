import { describe, expect, it } from 'vitest';
import { parseVideoLink } from './videoLink';

// The server tests cover every link form and check that both copies of the parser are the same.
describe('parseVideoLink', () => {
  it('builds the YouTube embed and still', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.youtube.com/embed/dQw4w9WgXcQ'
    ]) {
      expect(parseVideoLink(url)).toEqual({
        provider: 'youtube',
        id: 'dQw4w9WgXcQ',
        embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
        thumbnailUrl: 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
      });
    }
  });

  it('builds the Vimeo embed', () => {
    for (const url of ['https://vimeo.com/76979871', 'https://player.vimeo.com/video/76979871']) {
      expect(parseVideoLink(url)).toEqual({
        provider: 'vimeo',
        id: '76979871',
        embedUrl: 'https://player.vimeo.com/video/76979871'
      });
    }
  });

  it('treats everything else as not a link', () => {
    for (const url of [
      undefined,
      'http://youtu.be/dQw4w9WgXcQ',
      'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ',
      'https://example.com/76979871',
      'https://firebasestorage.googleapis.com/v0/b/x/o/how-to.mp4?alt=media'
    ]) {
      expect(parseVideoLink(url)).toBeNull();
    }
  });
});
