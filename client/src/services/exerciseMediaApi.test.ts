import { beforeEach, expect, it, vi } from 'vitest';
import { captureVideoPoster } from '../utils/videoPoster';
import { uploadExerciseVideo } from './exerciseMediaApi';
import { uploadExerciseFile, uploadExerciseHowToVideo } from './exerciseVideoStorage';

vi.mock('../utils/videoPoster');
vi.mock('./api', () => ({ api: vi.fn() }));
vi.mock('./exerciseVideoStorage', () => ({
  uploadExerciseFile: vi.fn(),
  uploadExerciseHowToVideo: vi.fn(),
  validateExerciseVideoFile: vi.fn()
}));

const movie = new File(['movie'], 'a.mp4', { type: 'video/mp4' });
const poster = new File(['jpeg'], 'poster.jpg', { type: 'image/jpeg' });
const exercise = (imageUrl: string | null) =>
  ({ id: 'bench', imageUrl, howToVideoUrl: 'https://media.test/a.mp4' }) as Awaited<ReturnType<typeof uploadExerciseHowToVideo>>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(captureVideoPoster).mockResolvedValue(poster);
  vi.mocked(uploadExerciseHowToVideo).mockResolvedValue(exercise(null));
});

it('uploads a poster after the video', async () => {
  vi.mocked(uploadExerciseFile).mockResolvedValue(exercise('https://media.test/poster.jpg'));
  expect((await uploadExerciseVideo('bench', movie)).imageUrl).toBe('https://media.test/poster.jpg');
  expect(uploadExerciseFile).toHaveBeenCalledWith('/api/admin/exercises/bench/image?poster=1', 'image', poster);
});

it('leaves an admin GIF alone', async () => {
  vi.mocked(uploadExerciseHowToVideo).mockResolvedValue(exercise('https://media.test/a.gif'));
  expect((await uploadExerciseVideo('bench', movie)).imageUrl).toBe('https://media.test/a.gif');
  expect(uploadExerciseFile).not.toHaveBeenCalled();
});

it('still saves the video when the poster fails, but reports a failed video', async () => {
  vi.mocked(captureVideoPoster).mockResolvedValueOnce(null);
  expect(await uploadExerciseVideo('bench', movie)).toEqual(exercise(null));
  vi.mocked(uploadExerciseFile).mockRejectedValue(new Error('storage is down'));
  expect(await uploadExerciseVideo('bench', movie)).toEqual(exercise(null));

  vi.mocked(uploadExerciseHowToVideo).mockRejectedValue(new Error('too big'));
  await expect(uploadExerciseVideo('bench', movie)).rejects.toThrow('too big');
});
