import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nextBuildNumber } from './asc-next-build-number.mjs';
import { selectReleasePullRequest } from './release-pr.mjs';
import {
  nextMarketingVersion,
  resolveStoreVersions,
  versionNamesFromPlayTracks,
} from './store-version.mjs';

const dec3 = {
  approvedVersions: ['1.0', '1.0.1'],
  presentVersions: ['1.0', '1.0.1', '1.0.2'],
  iosBuildNumbers: ['9', '19', '1.0.2'],
  playTracks: [
    {
      track: 'internal',
      releases: [{ name: '1.0 (6)', versionCodes: ['6'], status: 'completed' }],
    },
  ],
};

test('Dec 3: marketing version stays on the open 1.0.2 train and build numbers move', () => {
  const ios = resolveStoreVersions({ ...dec3, platform: 'ios', nextBuildNumber });
  assert.deepEqual(ios, { marketingVersion: '1.0.2', buildNumber: 20 });

  const android = resolveStoreVersions({ ...dec3, platform: 'android', nextBuildNumber });
  assert.deepEqual(android, { marketingVersion: '1.0.2', versionCode: 7 });
});

test('an approved 1.0.2 closes that train', () => {
  const resolved = resolveStoreVersions({
    ...dec3,
    approvedVersions: ['1.0.1', '1.0.2'],
    platform: 'ios',
    nextBuildNumber,
  });
  assert.equal(resolved.marketingVersion, '1.0.3');
  assert.equal(resolved.buildNumber, 20);
});

test('a higher uploaded train is kept instead of jumping back to approved+1', () => {
  assert.equal(
    nextMarketingVersion({ approved: ['1.0.1'], present: ['1.0.2', '1.0.5'] }),
    '1.0.5'
  );
});

test('manual override must be above the approved version and is not the web version', () => {
  assert.equal(
    nextMarketingVersion({ approved: ['1.0.1'], present: ['1.0.2'], explicit: '1.0.2' }),
    '1.0.2'
  );
  assert.equal(
    nextMarketingVersion({ approved: ['1.0.1'], present: ['1.0.2'], explicit: '1.0.4' }),
    '1.0.4'
  );
  assert.throws(
    () => nextMarketingVersion({ approved: ['1.0.1'], present: ['1.0.2'], explicit: '1.0' }),
    /not above the latest approved version 1\.0\.1/
  );
  assert.throws(
    () => nextMarketingVersion({ approved: ['1.0.1'], present: ['1.0.2'], explicit: '1.0.1' }),
    /not above/
  );
  assert.throws(
    () => nextMarketingVersion({ approved: ['1.0.1'], present: ['1.0.2'], explicit: '0.47.1' }),
    /not above/
  );
});

test('refuses to guess when the store listing is behind the last known upload', () => {
  assert.throws(
    () => resolveStoreVersions({
      ...dec3,
      iosBuildNumbers: ['9'],
      platform: 'ios',
      nextBuildNumber,
    }),
    /expected at least 19/
  );
  assert.throws(
    () => resolveStoreVersions({
      ...dec3,
      playTracks: [{ releases: [{ versionCodes: ['5'] }] }],
      platform: 'android',
      nextBuildNumber,
    }),
    /expected at least 6/
  );
});

test('explicit build numbers and version codes cannot reuse an upload', () => {
  assert.throws(
    () => resolveStoreVersions({
      ...dec3,
      platform: 'ios',
      explicitBuildNumber: '19',
      nextBuildNumber,
    }),
    /not higher than the highest uploaded build \(19\)/
  );
  assert.equal(
    resolveStoreVersions({
      ...dec3,
      platform: 'ios',
      explicitBuildNumber: '21',
      nextBuildNumber,
    }).buildNumber,
    21
  );
  assert.throws(
    () => resolveStoreVersions({
      ...dec3,
      platform: 'android',
      explicitVersionCode: '6',
      nextBuildNumber,
    }),
    /not higher than the highest version code already on Play \(6\)/
  );
});

test('Play release names are the versionName this workflow writes', () => {
  assert.deepEqual(
    versionNamesFromPlayTracks([
      { releases: [{ name: '1.0 (6)' }, { name: 'internal' }, { name: '1.0.2' }] },
    ]),
    ['1.0', '1.0.2']
  );
});

test('release PR number comes from the action, then the REST list, never a negative placeholder', () => {
  assert.equal(selectReleasePullRequest({ actionNumber: '412', openPulls: [] }), 412);
  assert.equal(
    selectReleasePullRequest({
      actionNumber: '-1',
      openPulls: [{ number: 412, labels: [{ name: 'autorelease: pending' }] }],
    }),
    412
  );
  assert.equal(
    selectReleasePullRequest({
      actionNumber: '',
      openPulls: [{ number: 7, labels: [{ name: 'docs' }] }],
    }),
    null
  );
});

test('store workflows run after a successful release deploy and nowhere else automatically', () => {
  const deploy = readFileSync(new URL('../workflows/deploy.yml', import.meta.url), 'utf8');
  assert.match(deploy, /gh workflow run ios-testflight\.yml/);
  assert.match(deploy, /gh workflow run android-play\.yml/);
  assert.match(deploy, /--ref main -f "release_sha=\$\{\{ github\.sha \}\}"/);
  assert.doesNotMatch(deploy, /--ref "\$\{\{ github\.sha \}\}"/);
  assert.match(deploy, /git log -1 --format=%B "\$GITHUB_SHA"/);
  assert.match(deploy, /actions: write/);
  assert.match(deploy, /chore\(main\): release /);
  assert.match(deploy, /release-please--branches--main/);
  const storeJob = deploy.slice(deploy.indexOf('\n  store:'));
  const storeIf = storeJob.slice(0, storeJob.indexOf('\n    steps:'));
  assert.match(storeIf, /if: success\(\)/);
  assert.doesNotMatch(storeIf, /head_commit/);
  assert.doesNotMatch(deploy, /github\.event\.head_commit/);
  assert.match(deploy, /exit 0/);
  assert.doesNotMatch(deploy, /workflow_run:/);

  for (const file of ['ios-testflight.yml', 'android-play.yml']) {
    const workflow = readFileSync(new URL(`../workflows/${file}`, import.meta.url), 'utf8');
    const header = workflow.split(/^jobs:/m)[0];
    assert.match(header, /workflow_dispatch:/);
    assert.doesNotMatch(workflow, /workflow_run:/);
    assert.doesNotMatch(header, /\n {2}(push|pull_request):/);
    assert.match(workflow, /cancel-in-progress: false/);
    assert.match(workflow, /resolve-store-versions\.mjs/);
    assert.match(workflow, /release_sha:/);
    assert.match(workflow, /ref: \$\{\{ inputs\.release_sha \|\| github\.sha \}\}/);
    assert.match(workflow, /fetch-depth: 0/);
    assert.match(workflow, /\[0-9a-f\]\{40\}/);
    assert.match(workflow, /git merge-base --is-ancestor "\$RELEASE_SHA" origin\/main/);
    assert.doesNotMatch(workflow, /default: '1\.0'/);
  }

  const ios = readFileSync(new URL('../workflows/ios-testflight.yml', import.meta.url), 'utf8');
  assert.match(ios, /group: ios-testflight/);
  assert.match(ios, /CODE_SIGNING_ALLOWED=NO/);
  assert.match(ios, /asc-certificate-counts\.mjs/);
  assert.doesNotMatch(ios, /appStoreVersionSubmissions/);
  assert.doesNotMatch(ios, /IOS_DISTRIBUTION_P12/);

  const android = readFileSync(new URL('../workflows/android-play.yml', import.meta.url), 'utf8');
  assert.match(android, /group: android-play/);
  assert.match(android, /tracks\/internal/);
  assert.doesNotMatch(android, /tracks\/(production|beta|alpha)/);
});

test('release-please merges the PR it just opened instead of searching for the label', () => {
  const workflow = readFileSync(new URL('../workflows/release-please.yml', import.meta.url), 'utf8');
  assert.match(workflow, /fromJSON\(steps\.release\.outputs\.pr\)\.number/);
  assert.match(workflow, /release-pr\.mjs/);
  assert.match(workflow, /repos\/\$\{REPO\}\/pulls\?state=open/);
  assert.doesNotMatch(workflow, /gh pr list/);
  assert.doesNotMatch(workflow, /autorelease: pending' --state open/);
});
