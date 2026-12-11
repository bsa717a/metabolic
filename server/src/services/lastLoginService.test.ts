import assert from 'node:assert/strict';
import { it } from 'node:test';
import { getLastLoginTimes } from './lastLoginService.js';

type Auth = NonNullable<Parameters<typeof getLastLoginTimes>[1]>;
type Batch = Parameters<Auth['getUsers']>[0];
type Record = Awaited<ReturnType<Auth['getUsers']>>['users'][number];

const older = 'Wed, 09 Dec 2026 15:42:00 GMT';
const newer = 'Thu, 10 Dec 2026 15:42:00 GMT';
const iso = '2026-12-10T15:42:00.000Z';

function appUser(uid: string, email = uid + '@example.test') {
  return { id: 'db-' + uid, firebaseUid: uid, email };
}

function fakeAuth(records: Record[], failCall?: number) {
  const calls: Batch[] = [];
  return {
    calls,
    async getUsers(batch: Batch) {
      calls.push(batch);
      if (calls.length === failCall) {
        throw Object.assign(new Error('private identifier'), { code: 'auth/internal-error' });
      }
      return { users: records.filter(record => batch.some(id =>
        'uid' in id ? id.uid === record.uid : id.email === record.email?.toLowerCase()
      )) };
    }
  };
}

it('looks up 250 real UIDs in batches of 100, 100 and 50', async () => {
  const users = Array.from({ length: 250 }, (_, i) => appUser('uid-' + i));
  const auth = fakeAuth(users.map(user => ({ uid: user.firebaseUid, metadata: { lastSignInTime: newer } })));
  const times = await getLastLoginTimes(users, auth);
  assert.deepEqual(auth.calls.map(batch => batch.length), [100, 100, 50]);
  assert.deepEqual(auth.calls.flat(), users.map(user => ({ uid: user.firebaseUid })));
  assert.deepEqual([...times.values()], users.map(() => iso));
});

it('looks up placeholder and missing UIDs by deduplicated email and skips blank emails', async () => {
  const users = [
    appUser('legacy-1', 'User@example.test'), appUser('seed-2', 'USER@example.test'),
    appUser('merged-3', 'other@example.test'), appUser('stale', 'other@example.test'),
    appUser('legacy-4', '  ')
  ];
  const auth = fakeAuth([
    { uid: 'real-1', email: 'USER@example.test', metadata: { lastRefreshTime: newer, lastSignInTime: older } },
    { uid: 'real-2', email: 'other@example.test', metadata: { lastRefreshTime: older, lastSignInTime: newer } }
  ]);
  const times = await getLastLoginTimes(users, auth);
  assert.deepEqual(auth.calls, [[{ uid: 'stale' }], [{ email: 'user@example.test' }, { email: 'other@example.test' }]]);
  assert.deepEqual(users.map(user => times.get(user.id)), [iso, iso, iso, iso, null]);
});

it('keeps missing users and missing or invalid timestamps null', async () => {
  const users = ['never', 'invalid', 'one-valid', 'missing'].map(uid => appUser(uid));
  const auth = fakeAuth([
    { uid: 'never', metadata: {} },
    { uid: 'invalid', metadata: { lastSignInTime: '', lastRefreshTime: 'invalid' } },
    { uid: 'one-valid', metadata: { lastSignInTime: 'invalid', lastRefreshTime: newer } }
  ]);
  const times = await getLastLoginTimes(users, auth);
  assert.deepEqual(auth.calls[1], [{ email: users[3].email }]);
  assert.deepEqual(users.map(user => times.get(user.id)), [null, null, iso, null]);
});

for (const prefix of ['uid-', 'legacy-']) {
  it('continues after a failed batch for ' + prefix + ' users', async () => {
    const users = Array.from({ length: 101 }, (_, i) => appUser(prefix + i));
    const auth = fakeAuth(users.map(user => ({
      uid: user.firebaseUid, email: user.email, metadata: { lastSignInTime: newer }
    })), 1);
    const warnings: string[] = [];
    const times = await getLastLoginTimes(users, auth, { warn: message => warnings.push(message) });
    assert.deepEqual(warnings, ['auth/internal-error']);
    assert.deepEqual(auth.calls.map(batch => batch.length), [100, 1]);
    assert.deepEqual(users.map(user => times.get(user.id)), [...Array(100).fill(null), iso]);
  });
}
