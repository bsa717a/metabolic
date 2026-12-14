import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock, type TestContext } from 'node:test';
import multipart from '@fastify/multipart';
import type { Role, User } from '@prisma/client';
import Fastify from 'fastify';
import { prisma } from '../db/prisma.js';

process.env.DATABASE_URL ??= 'postgresql://metabolic:metabolic_password@localhost:5433/metabolic';

let updateAdminExercise: typeof import('../services/adminService.js').updateAdminExercise;
let registerRoutes: typeof import('./exerciseMediaAdminRoutes.js').registerExerciseMediaAdminRoutes;

const BASE = '/api/admin/exercises/bench';
const stored = (file: string) =>
  `https://firebasestorage.googleapis.com/v0/b/test/o/exercise-images%2Fbench%2F${file}?alt=media&token=t`;
const UPLOADED_URL = stored('new.jpg');
const POSTER_URL = stored('poster-1111.jpg');
const NEW_POSTER_URL = stored('poster-2222.jpg');
const GIF_URL = stored('3333.gif');
const VIDEO_URL = 'https://old.test/video.mp4';
const NEW_VIDEO_URL = 'https://new.test/video.mp4';
const MB = 1024 * 1024;

const GIF = Buffer.from('GIF89a and the frames');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const WEBP = Buffer.from('RIFF\x10\0\0\0WEBPVP8 ');
const HEIC = Buffer.from('\0\0\0\x18ftypheic');
const HEIF = Buffer.from('\0\0\0\x18ftypmif1');
const padded = (start: Buffer, size: number) => Buffer.concat([start, Buffer.alloc(size - start.length)]);

/** One catalog exercise held in memory, so these run without PostgreSQL. */
let exercise: Record<string, unknown>;
const storage = {
  uploadImage: mock.fn(
    async (_id: string, _bytes: Buffer, _type: string, _name: string, options?: { poster?: boolean }) =>
      options?.poster ? NEW_POSTER_URL : UPLOADED_URL
  ),
  deleteImages: mock.fn(async (_id: string, _keepUrl?: string | null) => {}),
  deletePosters: mock.fn(async (_id: string, _keepUrl?: string | null) => {}),
  uploadVideo: mock.fn(async (_id: string, _bytes: Buffer, _type: string, _name: string) => NEW_VIDEO_URL),
  deleteVideos: mock.fn(async (_id: string) => {})
};

async function appFor(t: TestContext, role: Role | null) {
  // The same body limit as the real server: files may be bigger than it.
  const app = Fastify({ bodyLimit: 16 * MB });
  await app.register(multipart, { limits: { fileSize: 100 * MB } });
  if (role) {
    registerRoutes(app, async (request) => {
      request.appUser = { id: 'tester', role } as User;
    }, storage);
  } else {
    registerRoutes(app);
  }
  t.after(() => app.close());
  return app;
}

function upload(
  name: string,
  type: string,
  { field = 'image', bytes = JPEG, poster = false }: { field?: string; bytes?: string | Buffer; poster?: boolean } = {}
) {
  const payload = Buffer.concat([
    Buffer.from(
      `--x\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`
    ),
    typeof bytes === 'string' ? Buffer.from(bytes) : bytes,
    Buffer.from('\r\n--x--\r\n')
  ]);
  return {
    method: 'POST' as const,
    url: `${BASE}/image${poster ? '?poster=1' : ''}`,
    headers: { 'content-type': 'multipart/form-data; boundary=x' },
    payload
  };
}

const uploadVideo = (bytes: Buffer) => ({
  ...upload('a.mp4', 'video/mp4', { field: 'video', bytes }),
  url: `${BASE}/how-to-video`
});
const uploadPoster = () => upload('poster.jpg', 'image/jpeg', { poster: true });
const putLink = (url: unknown) => ({ method: 'PUT' as const, url: `${BASE}/how-to-video-link`, payload: { url } });

describe('exercise media admin API', () => {
  before(async () => {
    ({ registerExerciseMediaAdminRoutes: registerRoutes } = await import('./exerciseMediaAdminRoutes.js'));
    ({ updateAdminExercise } = await import('../services/adminService.js'));
    // mock.method cannot see methods on Prisma's proxied delegates, so replace them directly.
    Object.assign(prisma.exercise, {
      findUnique: async ({ where }: { where: { id: string } }) => (where.id === exercise.id ? exercise : null),
      findUniqueOrThrow: async () => exercise,
      update: async ({ data }: { data: object }) => Object.assign(exercise, data),
      updateMany: async ({ where, data }: { where: object; data: object }) => {
        const matches = Object.entries(where).every(([key, value]) => exercise[key] === value);
        if (matches) Object.assign(exercise, data);
        return { count: matches ? 1 : 0 };
      }
    });
  });

  beforeEach(() => {
    exercise = {
      id: 'bench',
      name: 'Bench',
      imageUrl: 'https://old.test/photo.jpg',
      howToVideoUrl: VIDEO_URL,
      createdAt: new Date('2026-12-14')
    };
    for (const fn of Object.values(storage)) fn.mock.resetCalls();
  });

  it('is admin only', async (t) => {
    const requests = [
      upload('a.jpg', 'image/jpeg'),
      upload('a.gif', 'image/gif', { bytes: GIF }),
      uploadPoster(),
      uploadVideo(Buffer.from('frames')),
      { method: 'DELETE' as const, url: `${BASE}/image` },
      { method: 'DELETE' as const, url: `${BASE}/how-to-video` },
      putLink('https://youtu.be/dQw4w9WgXcQ')
    ];
    for (const [role, status] of [[null, 401], ['USER', 403], ['COACH', 403]] as const) {
      const app = await appFor(t, role);
      for (const request of requests) {
        assert.equal((await app.inject(request)).statusCode, status, `${role} ${request.method} ${request.url}`);
      }
    }
    assert.equal(exercise.imageUrl, 'https://old.test/photo.jpg');
    assert.equal(exercise.howToVideoUrl, 'https://old.test/video.mp4');
  });

  it('accepts every image type and keeps only the new file', async (t) => {
    const app = await appFor(t, 'ADMIN');
    for (const [name, type, bytes] of [
      ['a.gif', 'image/gif', GIF],
      ['old.gif', 'image/gif', Buffer.from('GIF87a')],
      ['a.jpg', 'image/jpeg', JPEG],
      ['a.png', 'image/png', PNG],
      ['a.webp', 'image/webp', WEBP],
      ['a.heic', 'image/heic', HEIC],
      ['a.heic', 'image/heic', HEIF],
      ['a.heif', 'application/octet-stream', HEIF]
    ] as const) {
      const response = await app.inject(upload(name, type, { bytes }));
      assert.equal(response.statusCode, 200, name);
      assert.equal(response.json().imageUrl, UPLOADED_URL);
      assert.equal(response.json().howToVideoUrl, VIDEO_URL);
    }
    assert.deepEqual(storage.deleteImages.mock.calls[0].arguments, ['bench', UPLOADED_URL]);
  });

  it('hands a GIF to Storage untouched, up to 25 MB', async (t) => {
    const app = await appFor(t, 'ADMIN');
    for (const bytes of [GIF, padded(GIF, 18 * MB), padded(GIF, 25 * MB)]) {
      storage.uploadImage.mock.resetCalls();
      assert.equal((await app.inject(upload('a.gif', 'image/gif', { bytes }))).statusCode, 200);
      const [id, sent, type, name] = storage.uploadImage.mock.calls[0].arguments;
      assert.deepEqual([id, type, name], ['bench', 'image/gif', 'a.gif']);
      assert.ok(sent.equals(bytes));
    }
  });

  it('rejects other types, mislabeled files, big files and missing files', async (t) => {
    const app = await appFor(t, 'SUPER_ADMIN');
    for (const [request, message] of [
      [upload('a.svg', 'image/svg+xml'), /GIF, JPEG/],
      [upload('fake.jpg', 'text/html'), /GIF, JPEG/],
      [upload('a.pdf', 'application/octet-stream'), /GIF, JPEG/],
      [upload('a.gif', 'image/gif', { bytes: 'just some text' }), /not a real GIF/],
      [upload('a.gif', 'image/gif', { bytes: '' }), /not a real GIF/],
      [upload('a.gif', 'image/gif', { bytes: JPEG }), /not a real GIF/],
      [upload('a.jpg', 'image/jpeg', { bytes: GIF }), /not a real JPG/],
      [upload('a.png', 'image/png', { bytes: 'text' }), /not a real PNG/],
      [upload('a.webp', 'image/webp', { bytes: 'RIFF1234WAVE' }), /not a real WEBP/],
      [upload('a.heic', 'image/heic', { bytes: '\0\0\0\x18ftypisom' }), /not a real HEIC/],
      [upload('a.jpg', 'image/jpeg', { field: 'video' }), /required/],
      [upload('big.jpg', 'image/jpeg', { bytes: padded(JPEG, 10 * MB + 1) }), /image must be 10 MB/],
      [upload('huge.jpg', 'image/jpeg', { bytes: padded(JPEG, 25 * MB + 1) }), /image must be 10 MB/],
      [upload('big.gif', 'image/gif', { bytes: padded(GIF, 25 * MB + 1) }), /GIF must be 25 MB/],
      [{ method: 'POST' as const, url: `${BASE}/image` }, /required/]
    ] as const) {
      const response = await app.inject(request);
      assert.equal(response.statusCode, 400);
      assert.match(response.json().error, message);
    }
    assert.equal(storage.uploadImage.mock.callCount(), 0);
    assert.equal(exercise.imageUrl, 'https://old.test/photo.jpg');
  });

  it('takes a video up to 30 MB and rejects a bigger one', async (t) => {
    const app = await appFor(t, 'ADMIN');
    const accepted = await app.inject(uploadVideo(Buffer.alloc(30 * MB)));
    assert.equal(accepted.statusCode, 200);
    assert.equal(accepted.json().howToVideoUrl, NEW_VIDEO_URL);
    assert.equal(storage.uploadVideo.mock.calls[0].arguments[1].length, 30 * MB);

    storage.uploadVideo.mock.resetCalls();
    exercise.howToVideoUrl = VIDEO_URL;
    const rejected = await app.inject(uploadVideo(Buffer.alloc(30 * MB + 1)));
    assert.equal(rejected.statusCode, 400);
    assert.match(rejected.json().error, /30 MB or smaller.*YouTube or Vimeo/);
    assert.equal(storage.uploadVideo.mock.callCount(), 0);
    assert.equal(exercise.howToVideoUrl, VIDEO_URL);
  });

  it('stores a video poster only over nothing or an older poster', async (t) => {
    const app = await appFor(t, 'ADMIN');
    for (const imageUrl of [null, POSTER_URL]) {
      exercise.imageUrl = imageUrl;
      const response = await app.inject(uploadPoster());
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().imageUrl, NEW_POSTER_URL);
      assert.deepEqual(storage.uploadImage.mock.calls.at(-1)?.arguments[4], { poster: true });
      assert.deepEqual(storage.deletePosters.mock.calls.at(-1)?.arguments, ['bench', NEW_POSTER_URL]);
    }

    storage.uploadImage.mock.resetCalls();
    for (const imageUrl of [GIF_URL, stored('4444.jpg')]) {
      exercise.imageUrl = imageUrl;
      const response = await app.inject(uploadPoster());
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().imageUrl, imageUrl);
    }
    assert.equal(storage.uploadImage.mock.callCount(), 0);
    assert.equal(storage.deleteImages.mock.callCount(), 0);
  });

  it('takes a poster only for an uploaded video, and only as a JPEG', async (t) => {
    const app = await appFor(t, 'ADMIN');
    exercise.imageUrl = null;
    assert.equal((await app.inject(upload('a.gif', 'image/gif', { bytes: GIF, poster: true }))).statusCode, 400);
    for (const howToVideoUrl of [null, 'https://youtu.be/dQw4w9WgXcQ']) {
      exercise.howToVideoUrl = howToVideoUrl;
      assert.equal((await app.inject(uploadPoster())).json().imageUrl, null);
    }
    assert.equal(storage.uploadImage.mock.callCount(), 0);
  });

  it('keeps a GIF that another admin adds while the poster uploads', async (t) => {
    const app = await appFor(t, 'ADMIN');
    exercise.imageUrl = null;
    storage.uploadImage.mock.mockImplementationOnce(async () => {
      exercise.imageUrl = GIF_URL;
      return NEW_POSTER_URL;
    });
    assert.equal((await app.inject(uploadPoster())).json().imageUrl, GIF_URL);
    assert.deepEqual(storage.deletePosters.mock.calls[0].arguments, ['bench', GIF_URL]);
  });

  it('drops the poster with its video, and keeps an admin GIF', async (t) => {
    const app = await appFor(t, 'ADMIN');
    for (const request of [{ method: 'DELETE' as const, url: `${BASE}/how-to-video` }, putLink('https://vimeo.com/76979871')]) {
      for (const [before, after] of [[POSTER_URL, null], [GIF_URL, GIF_URL]]) {
        Object.assign(exercise, { imageUrl: before, howToVideoUrl: VIDEO_URL });
        storage.deletePosters.mock.resetCalls();
        const response = await app.inject(request);
        assert.equal(response.statusCode, 200);
        assert.equal(response.json().imageUrl, after);
        assert.notEqual(response.json().howToVideoUrl, VIDEO_URL);
        assert.equal(storage.deletePosters.mock.callCount(), after ? 0 : 1);
      }
    }
    assert.equal(storage.deleteImages.mock.callCount(), 0);
  });

  // The admin exercise form and the video upload save through updateAdminExercise.
  it('drops only a poster when the video is replaced or removed elsewhere', async () => {
    for (const howToVideoUrl of ['https://old.test/video-2.mp4', null]) {
      for (const [before, after] of [[POSTER_URL, null], [GIF_URL, GIF_URL]]) {
        Object.assign(exercise, { imageUrl: before, howToVideoUrl: VIDEO_URL });
        assert.equal((await updateAdminExercise('bench', { howToVideoUrl })).imageUrl, after);
      }
    }
    Object.assign(exercise, { imageUrl: POSTER_URL, howToVideoUrl: VIDEO_URL });
    assert.equal((await updateAdminExercise('bench', { name: 'Bench 2', howToVideoUrl: VIDEO_URL })).imageUrl, POSTER_URL);
    assert.equal((await updateAdminExercise('bench', { name: 'Bench 3' })).imageUrl, POSTER_URL);
  });

  it('saves YouTube and Vimeo links and rejects other hosts', async (t) => {
    const app = await appFor(t, 'ADMIN');
    for (const url of ['https://youtu.be/dQw4w9WgXcQ', 'https://vimeo.com/76979871']) {
      const response = await app.inject(putLink(url));
      assert.equal(response.statusCode, 200);
      assert.equal(response.json().howToVideoUrl, url);
    }
    assert.equal(storage.deleteVideos.mock.callCount(), 2);
    for (const url of ['https://example.com/v.mp4', 'http://youtu.be/dQw4w9WgXcQ', '', null]) {
      assert.equal((await app.inject(putLink(url))).statusCode, 400, String(url));
    }
    assert.equal(exercise.howToVideoUrl, 'https://vimeo.com/76979871');
  });

  it('removes the image and the video, even when Storage cleanup fails', async (t) => {
    const app = await appFor(t, 'ADMIN');
    storage.deleteImages.mock.mockImplementationOnce(async () => {
      throw new Error('storage is down');
    });
    const image = await app.inject({ method: 'DELETE', url: `${BASE}/image` });
    assert.equal(image.statusCode, 200);
    assert.equal(image.json().imageUrl, null);
    assert.equal(image.json().howToVideoUrl, 'https://old.test/video.mp4');

    const video = await app.inject({ method: 'DELETE', url: `${BASE}/how-to-video` });
    assert.equal(video.statusCode, 200);
    assert.equal(video.json().howToVideoUrl, null);
  });

  it('answers 404 for an exercise that does not exist', async (t) => {
    const app = await appFor(t, 'ADMIN');
    const response = await app.inject({ method: 'DELETE', url: '/api/admin/exercises/nope/image' });
    assert.equal(response.statusCode, 404);
  });
});
