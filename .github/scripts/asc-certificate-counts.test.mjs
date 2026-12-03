import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  assertCloudCertificatePresent,
  assertNoNewSigningCertificates,
  formatCertificateReport,
  summarizeCertificates,
} from './asc-certificate-counts.mjs';

const cloud = {
  id: 'CLOUD1',
  certificateType: 'DISTRIBUTION',
  displayName: 'Cloud Managed Apple Distribution',
};
const classic = {
  id: 'DIST1',
  certificateType: 'IOS_DISTRIBUTION',
  displayName: 'Apple Distribution: Cliffs Mama',
};
const createdViaApi = {
  id: 'DEV1',
  certificateType: 'DEVELOPMENT',
  displayName: 'Created via API',
};

test('cloud-managed distribution is not counted as a classic distribution certificate', () => {
  const summary = summarizeCertificates([cloud, classic, createdViaApi]);
  assert.equal(summary.cloudManagedDistribution.length, 1);
  assert.equal(summary.distribution.length, 1);
  assert.equal(summary.development.length, 1);
  assert.match(formatCertificateReport(summary), /development certificates: 1/);
  assert.match(formatCertificateReport(summary), /cloud-managed distribution certificates: 1/);
});

test('a managed certificate type or display name counts as cloud-managed distribution', () => {
  const byType = summarizeCertificates([
    { certificateType: 'IOS_DISTRIBUTION_MANAGED', displayName: 'Apple Distribution Managed' },
  ]);
  assert.equal(byType.cloudManagedDistribution.length, 1);
  assert.equal(byType.distribution.length, 0);
  const byName = summarizeCertificates([
    { certificateType: 'DISTRIBUTION', displayName: 'Apple Distribution Managed' },
  ]);
  assert.equal(byName.cloudManagedDistribution.length, 1);
  assert.equal(byName.distribution.length, 0);
});

test('export is refused until a cloud-managed distribution certificate exists', () => {
  assert.throws(
    () => assertCloudCertificatePresent(summarizeCertificates([classic, createdViaApi])),
    /Derek or Hub/
  );
  assert.doesNotThrow(() => assertCloudCertificatePresent(summarizeCertificates([cloud])));
});

test('a run that mints a development or distribution certificate fails', () => {
  const before = summarizeCertificates([cloud, classic]);
  const after = summarizeCertificates([cloud, classic, createdViaApi]);
  assert.throws(() => assertNoNewSigningCertificates(before, after), /development 0 -> 1/);
  const extraDistribution = summarizeCertificates([
    cloud,
    classic,
    { certificateType: 'DISTRIBUTION', displayName: 'Apple Distribution: Created via API' },
  ]);
  assert.throws(() => assertNoNewSigningCertificates(before, extraDistribution), /distribution 1 -> 2/);
  const extraCloud = summarizeCertificates([
    cloud,
    classic,
    { certificateType: 'DISTRIBUTION', displayName: 'Cloud Managed Apple Distribution 2' },
  ]);
  assert.throws(
    () => assertNoNewSigningCertificates(before, extraCloud),
    /cloud-managed distribution 1 -> 2/
  );
  assert.doesNotThrow(() => assertNoNewSigningCertificates(before, summarizeCertificates([cloud, classic])));
});

test('the TestFlight archive cannot create a signing identity', () => {
  const workflow = readFileSync(new URL('../workflows/ios-testflight.yml', import.meta.url), 'utf8');
  const archive = workflow.slice(
    workflow.indexOf('- name: Archive'),
    workflow.indexOf('- name: Stamp entitlements')
  );
  assert.match(archive, /CODE_SIGNING_ALLOWED=NO/);
  assert.match(archive, /CODE_SIGNING_REQUIRED=NO/);
  assert.doesNotMatch(archive, /-allowProvisioningUpdates/);
  assert.doesNotMatch(archive, /-authenticationKeyPath/);
  assert.doesNotMatch(archive, /CODE_SIGN_IDENTITY/);
  const exportStep = workflow.slice(workflow.indexOf('- name: Export and upload'));
  assert.match(exportStep, /-allowProvisioningUpdates/);
  assert.match(exportStep, /-authenticationKeyPath/);
  assert.match(exportStep, /<string>automatic<\/string>/);
  assert.doesNotMatch(exportStep, /signingCertificate/);
  assert.doesNotMatch(workflow, /IOS_DISTRIBUTION_P12/);
  assert.match(workflow, /asc-certificate-counts\.mjs/);
  assert.match(workflow, /CERT_COUNT_COMPARE/);
});
