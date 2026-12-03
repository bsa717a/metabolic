#!/usr/bin/env node
/**
 * Resolve the marketing version and the iOS build or Android versionCode.
 *
 * Queries App Store Connect (approved train + uploaded versions + build
 * numbers) and, when a Play service account is available, the Play tracks.
 * Writes IOS_* or ANDROID_* into GITHUB_ENV. Does not upload anything.
 *
 * The web release-please version is intentionally not read.
 */
import { createSign } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  listAppStoreVersionRecords,
  listBuildVersions,
  listPreReleaseVersions,
  nextBuildNumber,
  signAppStoreConnectJwt,
} from './asc-next-build-number.mjs';
import {
  resolveStoreVersions,
  splitAppStoreVersions,
} from './store-version.mjs';

function base64url(value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value);
  return buffer.toString('base64url');
}

function redact(text) {
  return String(text)
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[redacted]')
    .slice(0, 500);
}

async function playMessage(response) {
  const text = await response.text();
  if (!text) return '';
  try {
    const json = JSON.parse(text);
    const status = json.error?.status || '';
    const message = json.error?.message || json.error_description || '';
    return redact([status, typeof message === 'string' ? message : ''].filter(Boolean).join(': '));
  } catch {
    return redact(text);
  }
}

function readAscPrivateKey() {
  if (process.env.ASC_KEY_PATH) return readFileSync(process.env.ASC_KEY_PATH, 'utf8');
  const raw = (process.env.ASC_KEY_P8_BASE64 || '').replace(/\s/g, '');
  if (!raw) {
    throw new Error('ASC_KEY_PATH or ASC_KEY_P8_BASE64 is required to read the App Store version');
  }
  const text = Buffer.from(raw, 'base64').toString('utf8');
  if (!text.includes('BEGIN PRIVATE KEY')) {
    throw new Error('ASC_KEY_P8_BASE64 must be base64 of the AuthKey .p8, not the raw key pasted into YAML.');
  }
  return text;
}

function readPlayAccount() {
  let parsed;
  if (process.env.PLAY_SA_PATH) {
    parsed = JSON.parse(readFileSync(process.env.PLAY_SA_PATH, 'utf8'));
  } else {
    const raw = (process.env.PLAY_SERVICE_ACCOUNT_JSON_BASE64 || '').replace(/\s/g, '');
    if (!raw) return null;
    try {
      parsed = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
    } catch {
      throw new Error('PLAY_SERVICE_ACCOUNT_JSON_BASE64 must be base64 of the service-account JSON.');
    }
  }
  const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key : '';
  const email = typeof parsed.client_email === 'string' ? parsed.client_email : '';
  if (parsed.type !== 'service_account' || !email.includes('@') || !privateKey.includes('BEGIN PRIVATE KEY')) {
    throw new Error('Play service account JSON must include client_email and private_key.');
  }
  return parsed;
}

async function playAccessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = `${header}.${payload}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const assertion = `${unsigned}.${base64url(signer.sign(account.private_key))}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(`Play service account was rejected (${response.status}). ${await playMessage(response)}`);
  }
  const json = await response.json();
  if (!json.access_token) throw new Error('Play token response had no access token.');
  return json.access_token;
}

async function listPlayTracks(account, packageName) {
  const token = await playAccessToken(account);
  const editResponse = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/edits`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    }
  );
  if (editResponse.status === 404) {
    throw new Error(`Play has no app for ${packageName}, or this service account cannot see it.`);
  }
  if (!editResponse.ok) {
    throw new Error(`Play edit failed (${editResponse.status}). ${await playMessage(editResponse)}`);
  }
  const edit = await editResponse.json();
  const tracksResponse = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(packageName)}/edits/${encodeURIComponent(edit.id)}/tracks`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!tracksResponse.ok) {
    throw new Error(`Play tracks request failed (${tracksResponse.status}). ${await playMessage(tracksResponse)}`);
  }
  const tracksJson = await tracksResponse.json();
  return tracksJson.tracks || [];
}

function appendEnv(lines) {
  const path = process.env.GITHUB_ENV;
  if (!path) throw new Error('GITHUB_ENV is not set');
  appendFileSync(path, `\n${lines.join('\n')}\n`);
}

async function main() {
  const platform = process.env.PLATFORM;
  const keyId = process.env.ASC_KEY_ID;
  const issuerId = process.env.ASC_ISSUER_ID;
  const appId = process.env.ASC_APP_ID || '6810053439';
  if (!keyId || !issuerId) {
    throw new Error('ASC_KEY_ID and ASC_ISSUER_ID are required to read the App Store version');
  }

  const token = signAppStoreConnectJwt({
    keyId,
    issuerId,
    privateKeyPem: readAscPrivateKey(),
  });
  const [builds, records, preRelease] = await Promise.all([
    listBuildVersions({ appId, token }),
    listAppStoreVersionRecords({ appId, token }),
    listPreReleaseVersions({ appId, token }),
  ]);
  if (records.length === 0) {
    throw new Error('App Store Connect returned no app store versions; refusing to guess a marketing version');
  }
  console.error(
    `App Store versions: ${records.map((record) => `${record.version} ${record.state}`).join(', ')}`
  );
  const split = splitAppStoreVersions(records);

  let playTracks = [];
  const playAccount = readPlayAccount();
  if (platform === 'android' && !playAccount) {
    throw new Error('PLAY_SA_PATH or PLAY_SERVICE_ACCOUNT_JSON_BASE64 is required to read the Play versionCode');
  }
  if (playAccount) {
    const packageName = process.env.PACKAGE_NAME || 'com.mastermetabolic.app';
    try {
      playTracks = await listPlayTracks(playAccount, packageName);
    } catch (error) {
      // Android cannot pick a versionCode without Play. iOS can still
      // stay above the approved App Store version from ASC alone.
      if (platform === 'android') throw error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Play version lookup failed; iOS marketing version will use App Store Connect only. ${message}`);
    }
  } else if (platform === 'ios') {
    console.error('Play service account is not set; marketing version uses App Store Connect only.');
  }

  const resolved = resolveStoreVersions({
    platform,
    approvedVersions: split.approved,
    presentVersions: [...split.present, ...preRelease],
    iosBuildNumbers: builds,
    playTracks,
    explicitMarketingVersion: process.env.INPUT_MARKETING_VERSION,
    explicitBuildNumber: process.env.INPUT_BUILD_NUMBER,
    explicitVersionCode: process.env.INPUT_VERSION_CODE,
    nextBuildNumber,
  });

  if (platform === 'ios') {
    appendEnv([
      `IOS_BUILD_NUMBER=${resolved.buildNumber}`,
      `IOS_MARKETING_VERSION=${resolved.marketingVersion}`,
    ]);
    console.log(`CURRENT_PROJECT_VERSION=${resolved.buildNumber} MARKETING_VERSION=${resolved.marketingVersion}`);
    return;
  }

  appendEnv([
    `ANDROID_VERSION_CODE=${resolved.versionCode}`,
    `ANDROID_VERSION_NAME=${resolved.marketingVersion}`,
  ]);
  console.log(`versionName=${resolved.marketingVersion} versionCode=${resolved.versionCode}`);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
