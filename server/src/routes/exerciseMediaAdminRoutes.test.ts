import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, mock, type TestContext } from 'node:test';
import multipart from '@fastify/multipart';
import type { Role, User } from '@prisma/client';
import Fastify from 'fastify';
import { prisma } from '../db/prisma.js';

process.env.DATABASE_URL ??= 'postgresql://metabolic:metabolic_password@localhost:5433/metabolic';

let registerRoutes: typeof import('./exerciseMediaAdminRoutes.js').registerExerciseMediaAdminRoutes;

const BASE = '/api/admin/exercises/bench';
const UPLOADED_URL = 'https://firebasestorage.googleapis.com/v0/b/test/o/exercise-images%2Fbench%2Fnew.jpg?alt=media&token=t';

/** One catalog exercise held in memory, so these run without PostgreSQL. */
let exercise: Record<string, unknown>;
const storage = {
  uploadImage: mock.fn(async () => UPLOADED_URL),
  deleteImages: mock.fn(async () => {}),
  deleteVideos: mock.fn(async () => {})
};

async function appFor(t: TestContext, role: Role | null) {
  const app = Fastify();
  await app.register(multipart, { limits: { fileSize: 100 * 1024 * 1024 } });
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

function upload(name: string, type: string, { field = 'image', bytes = 'photo' }: { field?: string; bytes?: string | Buffer } = {}) {
  const payload = Buffer.concat([
    Buffer.from(
      `--x\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`
    ),
    Buffer.from(bytes),
    Buffer.from('\r\n--x--\r\n')
  ]);
  return {
    method: 'POST' as const,
    url: `${BASE}/image`,
    headers: { 'content-type': 'multipart/form-data; boundary=x' },
    payload
  };
}

const putLink = (url: unknown) => ({ method: 'PUT' as const, url: `${BASE}/how-to-video-link`, payload: { url } });

describe('exercise media admin API', () => {
  before(async () => {
    ({ registerExerciseMediaAdminRoutes: registerRoutes } = await import('./exerciseMediaAdminRoutes.js'));
    // mock.method cannot see methods on Prisma's proxied delegates, so replace them directly.
    Object.assign(prisma.exercise, {
      findUnique: async ({ where }: { where: { id: string } }) => (where.id === exercise.id ? exercise : null),
      update: async ({ data }: { data: object }) => Object.assign(exercise, data)
    });
  });

  beforeEach(() => {
    exercise = {
      id: 'bench',
      name: 'Bench',
      imageUrl: 'https://old.test/photo.jpg',
      howToVideoUrl: 'https://old.test/video.mp4',
      createdAt: new Date('2026-12-14')
    };
    for (const fn of Object.values(storage)) fn.mock.resetCalls();
  });

  it('is admin only', async (t) => {
    const requests = [
      upload('a.jpg', 'image/jpeg'),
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

  it('uploads a photo and keeps only the new file', async (t) => {
    const app = await appFor(t, 'ADMIN');
    for (const [name, type] of [['a.jpg', 'image/jpeg'], ['a.png', 'image/png'], ['a.webp', 'image/webp'], ['a.heic', 'image/heic'], ['a.heif', 'application/octet-stream']]) {
      const response = await app.inject(upload(name, type));
      assert.equal(response.statusCode, 200, name);
      assert.equal(response.json().imageUrl, UPLOADED_URL);
      assert.equal(response.json().howToVideoUrl, 'https://old.test/video.mp4');
    }
    assert.deepEqual(storage.deleteImages.mock.calls[0].arguments, ['bench', UPLOADED_URL]);
  });

  it('rejects other file types, big files and missing files', async (t) => {
    const app = await appFor(t, 'SUPER_ADMIN');
    for (const request of [
      upload('a.gif', 'image/gif'),
      upload('a.svg', 'image/svg+xml'),
      upload('fake.jpg', 'text/html'),
      upload('a.pdf', 'application/octet-stream'),
      upload('a.jpg', 'image/jpeg', { field: 'video' }),
      upload('big.jpg', 'image/jpeg', { bytes: Buffer.alloc(10 * 1024 * 1024 + 1) }),
      { method: 'POST' as const, url: `${BASE}/image` }
    ]) {
      const response = await app.inject(request);
      assert.equal(response.statusCode, 400);
      assert.ok(response.json().error);
    }
    assert.equal(storage.uploadImage.mock.callCount(), 0);
    assert.equal(exercise.imageUrl, 'https://old.test/photo.jpg');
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

  it('removes the photo and the video, even when Storage cleanup fails', async (t) => {
    const app = await appFor(t, 'ADMIN');
    storage.deleteImages.mock.mockImplementationOnce(async () => {
      throw new Error('storage is down');
    });
    const photo = await app.inject({ method: 'DELETE', url: `${BASE}/image` });
    assert.equal(photo.statusCode, 200);
    assert.equal(photo.json().imageUrl, null);
    assert.equal(photo.json().howToVideoUrl, 'https://old.test/video.mp4');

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
