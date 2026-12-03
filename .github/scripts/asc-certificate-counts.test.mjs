import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  assertExportCertificateCounts,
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
  const report = formatCertificateReport(summary);
  assert.match(report, /development certificates: 1/);
  assert.match(report, /distribution certificates: 2/);
  assert.match(report, /cloud-like distribution certificates: 1/);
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

test('the before-archive log does not require a cloud-managed certificate', () => {
  const workflow = readFileSync(new URL('../workflows/ios-testflight.yml', import.meta.url), 'utf8');
  assert.match(workflow, /A missing cloud-managed label must not skip the upload/);
  assert.doesNotMatch(workflow, /will not export/);
});

test('development growth fails, and distribution may grow by one only from zero', () => {
  const none = summarizeCertificates([]);
  const firstCloud = summarizeCertificates([cloud]);
  assert.equal(
    assertExportCertificateCounts(none, firstCloud),
    '  id=CLOUD1 name=Cloud Managed Apple Distribution type=DISTRIBUTION'
  );

  const withClassic = summarizeCertificates([classic]);
  const second = summarizeCertificates([
    classic,
    { id: 'DIST2', certificateType: 'DISTRIBUTION', displayName: 'Apple Distribution: Created via API' },
  ]);
  assert.throws(
    () => assertExportCertificateCounts(withClassic, second),
    /id=DIST2 name=Apple Distribution: Created via API type=DISTRIBUTION/
  );

  assert.throws(
    () => assertExportCertificateCounts(none, summarizeCertificates([cloud, classic])),
    /distribution certificates 0 -> 2/
  );

  const before = summarizeCertificates([cloud, classic]);
  assert.throws(
    () => assertExportCertificateCounts(before, summarizeCertificates([cloud, classic, createdViaApi])),
    /id=DEV1 name=Created via API type=DEVELOPMENT/
  );
  assert.equal(assertExportCertificateCounts(before, summarizeCertificates([cloud, classic])), '');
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
