import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import test from 'node:test';

test('every script entrypoint imports, including resolve-store-versions', async () => {
  const dir = new URL('./', import.meta.url);
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.mjs') && !name.endsWith('.test.mjs'))
    .sort();
  assert.ok(files.includes('resolve-store-versions.mjs'));
  assert.ok(files.includes('asc-next-build-number.mjs'));
  assert.ok(files.includes('asc-certificate-counts.mjs'));
  assert.ok(files.includes('release-pr.mjs'));
  assert.ok(files.includes('store-version.mjs'));

  for (const file of files) {
    await import(new URL(file, dir).href);
  }

  const asc = await import('./asc-next-build-number.mjs');
  for (const name of [
    'listBuildVersions',
    'listAppStoreVersionRecords',
    'listPreReleaseVersions',
    'nextBuildNumber',
    'signAppStoreConnectJwt',
  ]) {
    assert.equal(typeof asc[name], 'function', name);
  }

  const versions = await import('./store-version.mjs');
  assert.equal(typeof versions.resolveStoreVersions, 'function');
  assert.equal(typeof versions.splitAppStoreVersions, 'function');

  const release = await import('./release-pr.mjs');
  assert.equal(typeof release.selectReleasePullRequest, 'function');

  const certs = await import('./asc-certificate-counts.mjs');
  assert.equal(typeof certs.summarizeCertificates, 'function');
  assert.equal(typeof certs.assertExportCertificateCounts, 'function');
});
