import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadExerciseImage } from './exerciseMediaApi';
import { uploadExerciseHowToVideo, validateExerciseVideoFile } from './exerciseVideoStorage';

vi.mock('./auth', () => ({ getIdToken: vi.fn(async () => 'token'), forceTokenRefresh: vi.fn() }));

const MB = 1024 * 1024;
/** Only the size matters here, so skip allocating the bytes. */
function sized(bytes: number, name = 'a.mp4', type = 'video/mp4') {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: bytes });
  return file;
}
const respond = (status: number, body: string) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })));

afterEach(() => vi.unstubAllGlobals());

describe('exercise video size', () => {
  it('allows 30 MB and says how big a larger file is', () => {
    expect(() => validateExerciseVideoFile(sized(30 * MB))).not.toThrow();
    expect(() => validateExerciseVideoFile(sized(30 * MB + 1))).toThrow('This video is 31 MB.');
    expect(() => validateExerciseVideoFile(sized(48 * MB))).toThrow(
      'This video is 48 MB. Videos must be 30 MB or smaller. Try compressing it (for example, export at 720p) or paste a YouTube or Vimeo link instead.'
    );
  });

  it('explains an HTML 413 from Cloud Run', async () => {
    respond(413, '<html>Request Entity Too Large</html>');
    await expect(uploadExerciseHowToVideo('bench', sized(29 * MB))).rejects.toThrow('Videos must be 30 MB or smaller.');
    await expect(uploadExerciseImage('bench', sized(MB, 'a.gif', 'image/gif'))).rejects.toThrow(
      'Each GIF must be 25 MB or smaller.'
    );
  });

  it('does not blame the size for other failures', async () => {
    respond(502, '<html>Bad Gateway</html>');
    await expect(uploadExerciseHowToVideo('bench', sized(MB))).rejects.toThrow('Upload failed (error 502)');
    respond(400, JSON.stringify({ error: 'Please upload a video file.' }));
    await expect(uploadExerciseHowToVideo('bench', sized(MB))).rejects.toThrow('Please upload a video file.');
  });
});
