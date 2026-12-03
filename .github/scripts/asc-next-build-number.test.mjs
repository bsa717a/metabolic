import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { listAppStoreVersionRecords, nextBuildNumber, signAppStoreConnectJwt } from './asc-next-build-number.mjs';

test('explicit build number must clear both the floor and the highest upload', () => {
  assert.equal(nextBuildNumber([], { explicit: '10' }), 10);
  assert.equal(nextBuildNumber(['19'], { explicit: '20' }), 20);
  assert.throws(() => nextBuildNumber(['99'], { explicit: '12' }), /not higher than the highest uploaded build \(99\)/);
  assert.throws(() => nextBuildNumber([], { explicit: '9' }), /integer >= 10/);
  assert.throws(() => nextBuildNumber([], { explicit: '1.0' }), /positive integer/);
});

test('next build is one past the highest uploaded number, and at least 10', () => {
  assert.equal(nextBuildNumber([]), 10);
  assert.equal(nextBuildNumber(['1', '9', '8']), 10);
  assert.equal(nextBuildNumber(['9', '14', '3']), 15);
  assert.equal(nextBuildNumber(['9', '1.0.9', 'build-9']), 10);
});

test('TestFlight workflow pins Xcode 27.0 and does not run on push', () => {
  const workflow = readFileSync(new URL('../workflows/ios-testflight.yml', import.meta.url), 'utf8');
  const header = workflow.split(/^jobs:/m)[0];
  assert.match(header, /^on:\n {2}workflow_dispatch:/m);
  assert.match(header, /\n {2}workflow_run:/);
  assert.doesNotMatch(header, /\n {2}(push|pull_request):/);
  assert.match(workflow, /runs-on: xcode-27/);
  assert.match(workflow, /Xcode_27\.app/);
  assert.match(workflow, /27A266a/);
  assert.match(workflow, /minimumZoomScale = 1/);
  assert.match(workflow, /GOOGLE_SERVICE_INFO_PLIST_BASE64/);
  assert.match(workflow, /if: always\(\)/);
  assert.match(workflow, /^name: iOS TestFlight$/m);
  assert.doesNotMatch(workflow, /\$\{\{\s*runner\./);
  assert.match(workflow, /ASC_KEY_PATH=\$RUNNER_TEMP\/AuthKey\.p8/);
  assert.match(workflow, /CODE_SIGN_IDENTITY="Apple Distribution"/);
  assert.doesNotMatch(workflow, /default: '1\.0'/);
});

test('app store version records keep the version string and review state', async () => {
  const fetchImpl = async (url) => {
    assert.match(url, /\/apps\/6810053439\/appStoreVersions/);
    return {
      ok: true,
      json: async () => ({
        data: [
          { attributes: { versionString: '1.0.1', appStoreState: 'READY_FOR_SALE' } },
          { attributes: { versionString: '1.0.2', appStoreState: 'PREPARE_FOR_SUBMISSION' } },
        ],
      }),
    };
  };
  const records = await listAppStoreVersionRecords({ appId: '6810053439', token: 't', fetchImpl });
  assert.deepEqual(records, [
    { version: '1.0.1', state: 'READY_FOR_SALE' },
    { version: '1.0.2', state: 'PREPARE_FOR_SUBMISSION' },
  ]);
});

test('App Store Connect JWT is three segments and does not embed the PEM', () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const jwt = signAppStoreConnectJwt({
    keyId: 'TESTKEY123',
    issuerId: '00000000-0000-0000-0000-000000000000',
    privateKeyPem: pem,
    nowSeconds: 1_700_000_000,
  });
  assert.equal(jwt.split('.').length, 3);
  assert.equal(jwt.includes('BEGIN PRIVATE KEY'), false);
});
