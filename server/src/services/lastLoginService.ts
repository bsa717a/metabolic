import { getFirebaseAdmin } from '../auth/firebaseAdmin.js';
import { firebaseAuthErrorCode, shouldSkipFirebaseAuthUid } from './userDeletionFirebase.js';

type Identifier = { uid: string } | { email: string };
type Metadata = { lastSignInTime?: string | null; lastRefreshTime?: string | null };
type AuthLike = {
  getUsers(ids: Identifier[]): Promise<{ users: { uid: string; email?: string; metadata: Metadata }[] }>;
};
type User = { id: string; firebaseUid: string; email: string };

function latestLogin(metadata: Metadata): string | null {
  const times = [metadata.lastSignInTime, metadata.lastRefreshTime]
    .map(value => new Date(value ?? '').getTime())
    .filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : null;
}

export async function getLastLoginTimes(
  users: User[],
  auth?: AuthLike,
  logger: { warn(message: string): void } = console
): Promise<Map<string, string | null>> {
  const times = new Map<string, string | null>(users.map(user => [user.id, null]));
  const byUid = new Map<string, User>();
  const byEmail = new Map<string, User[]>();

  function queueEmail(user: User) {
    const email = user.email.trim().toLowerCase();
    if (!email) return;
    const group = byEmail.get(email);
    if (group) group.push(user);
    else byEmail.set(email, [user]);
  }

  for (const user of users) {
    if (shouldSkipFirebaseAuthUid(user.firebaseUid)) queueEmail(user);
    else byUid.set(user.firebaseUid, user);
  }

  async function lookup(batch: Identifier[]) {
    try {
      auth ??= getFirebaseAdmin().auth();
      return (await auth.getUsers(batch)).users;
    } catch (error) {
      // Firebase messages can contain the identifier or credential that caused the failure.
      const code = firebaseAuthErrorCode(error);
      logger.warn(/^auth\/[a-z-]+$/.test(code) ? code : 'Firebase last login lookup failed');
      return null;
    }
  }

  const uids = [...byUid.keys()];
  for (let i = 0; i < uids.length; i += 100) {
    const batch = uids.slice(i, i + 100);
    const records = await lookup(batch.map(uid => ({ uid })));
    if (!records) continue;
    const matches = new Map(records.map(record => [record.uid, record]));
    for (const uid of batch) {
      const user = byUid.get(uid)!;
      const record = matches.get(uid);
      if (record) times.set(user.id, latestLogin(record.metadata));
      else queueEmail(user);
    }
  }

  const emails = [...byEmail.keys()];
  for (let i = 0; i < emails.length; i += 100) {
    const batch = emails.slice(i, i + 100);
    const records = await lookup(batch.map(email => ({ email })));
    for (const record of records ?? []) {
      const time = latestLogin(record.metadata);
      for (const user of byEmail.get(record.email?.toLowerCase() ?? '') ?? []) {
        times.set(user.id, time);
      }
    }
  }
  return times;
}
