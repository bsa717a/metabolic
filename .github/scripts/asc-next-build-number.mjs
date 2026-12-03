#!/usr/bin/env node
/**
 * App Store Connect helpers for the store workflows.
 *
 * `nextBuildNumber` is one higher than the highest uploaded CFBundleVersion,
 * and never below 10. An explicit build number still has to clear that
 * highest upload. The store workflows go through resolve-store-versions.mjs,
 * which also requires the build to clear the last known upload (19).
 *
 * Stdout of this file, when run directly, is only the next build integer.
 * The API key is read from disk and is not printed.
 */
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BUILD_FLOOR = 10;

export function nextBuildNumber(versions, options = {}) {
  const floor = options.floor ?? BUILD_FLOOR;
  let max = 0;
  for (const version of versions) {
    const raw = String(version).trim();
    if (!/^[0-9]+$/.test(raw)) continue;
    const build = Number(raw);
    if (Number.isSafeInteger(build) && build > max) max = build;
  }
  const minimum = Math.max(max + 1, floor);

  const explicit = options.explicit;
  if (explicit !== undefined && explicit !== null && String(explicit).trim() !== '') {
    const raw = String(explicit).trim();
    if (!/^[0-9]+$/.test(raw)) {
      throw new Error('build_number must be a positive integer');
    }
    const build = Number(raw);
    if (!Number.isSafeInteger(build) || build < minimum) {
      throw new Error(
        max > 0
          ? `build_number ${raw} is not higher than the highest uploaded build (${max})`
          : `build_number must be an integer >= ${floor} so it cannot collide with TestFlight builds 1–${floor - 1}`
      );
    }
    return build;
  }
  return minimum;
}

function base64url(value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value);
  return buffer.toString('base64url');
}

export function signAppStoreConnectJwt({ keyId, issuerId, privateKeyPem, nowSeconds }) {
  const issuedAt = nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      iss: issuerId,
      iat: issuedAt,
      exp: issuedAt + 19 * 60,
      aud: 'appstoreconnect-v1',
    })
  );
  const unsigned = `${header}.${payload}`;
  const signer = createSign('SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer.sign({ key: privateKeyPem, dsaEncoding: 'ieee-p1363' });
  return `${unsigned}.${base64url(signature)}`;
}

async function paginateAsc(url, token, fetchImpl) {
  const pages = [];
  for (let page = 0; page < 10 && url; page += 1) {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const details = Array.isArray(body?.errors)
        ? body.errors.flatMap((error) =>
            [error?.title, error?.detail, error?.source?.parameter]
              .filter((value) => typeof value === 'string' && value)
          )
        : [];
      const message = [
        `App Store Connect request failed (${response.status}) for ${new URL(url).pathname}`,
        ...details,
      ].join(' | ');
      throw new Error((token ? message.replaceAll(token, '[redacted]') : message).slice(0, 500));
    }
    const body = await response.json();
    pages.push(body);
    url = body.links?.next || '';
  }
  return pages;
}

export async function listBuildVersions({ appId, token, fetchImpl = fetch }) {
  const versions = [];
  const url =
    `https://api.appstoreconnect.apple.com/v1/builds` +
    `?filter[app]=${encodeURIComponent(appId)}` +
    `&fields[builds]=version&limit=200&sort=-uploadedDate`;
  const pages = await paginateAsc(url, token, fetchImpl);
  for (const body of pages) {
    for (const item of body.data ?? []) {
      const version = item?.attributes?.version;
      if (version) versions.push(version);
    }
  }
  return versions;
}

export async function listAppStoreVersionRecords({ appId, token, fetchImpl = fetch }) {
  const records = [];
  const url =
    `https://api.appstoreconnect.apple.com/v1/apps/${encodeURIComponent(appId)}/appStoreVersions` +
    `?filter[platform]=IOS&fields[appStoreVersions]=versionString,appStoreState&limit=200`;
  const pages = await paginateAsc(url, token, fetchImpl);
  for (const body of pages) {
    for (const item of body.data ?? []) {
      const version = item?.attributes?.versionString;
      if (version) {
        records.push({ version, state: item?.attributes?.appStoreState || '' });
      }
    }
  }
  return records;
}

export async function listPreReleaseVersions({ appId, token, fetchImpl = fetch }) {
  const versions = [];
  const url =
    `https://api.appstoreconnect.apple.com/v1/preReleaseVersions` +
    `?filter[app]=${encodeURIComponent(appId)}&filter[platform]=IOS&fields[preReleaseVersions]=version&limit=200`;
  const pages = await paginateAsc(url, token, fetchImpl);
  for (const body of pages) {
    for (const item of body.data ?? []) {
      const version = item?.attributes?.version;
      if (version) versions.push(version);
    }
  }
  return versions;
}

async function main() {
  const explicit = process.env.BUILD_NUMBER ?? '';
  const keyId = process.env.ASC_KEY_ID;
  const issuerId = process.env.ASC_ISSUER_ID;
  const keyPath = process.env.ASC_KEY_PATH;
  const appId = process.env.ASC_APP_ID || '6810053439';
  if (!keyId || !issuerId || !keyPath) {
    throw new Error('ASC_KEY_ID, ASC_ISSUER_ID, and ASC_KEY_PATH are required to query the latest build');
  }

  const privateKeyPem = readFileSync(keyPath, 'utf8');
  const token = signAppStoreConnectJwt({ keyId, issuerId, privateKeyPem });
  const versions = await listBuildVersions({ appId, token });
  const numeric = versions.filter((version) => /^[0-9]+$/.test(String(version).trim()));
  const next = nextBuildNumber(versions, { explicit });
  console.error(`App Store Connect returned ${numeric.length} numeric build version(s); next is ${next}`);
  process.stdout.write(String(next));
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
