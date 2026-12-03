#!/usr/bin/env node
/**
 * Count Apple development and distribution certificates around TestFlight export.
 *
 * The before snapshot is only a log. The App Store Connect certificate type
 * enum has no MANAGED value, so a cloud-managed certificate may show up as an
 * ordinary distribution certificate (run 47141100068 exported with one already
 * on the team). After export, any new development certificate fails the job.
 * A distribution certificate may appear only when the team had none, and only
 * one, which is the first cloud-managed certificate. Any other increase fails.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { signAppStoreConnectJwt } from './asc-next-build-number.mjs';

const DEVELOPMENT_TYPES = new Set([
  'DEVELOPMENT',
  'IOS_DEVELOPMENT',
  'MAC_APP_DEVELOPMENT',
]);

const DISTRIBUTION_TYPES = new Set([
  'DISTRIBUTION',
  'IOS_DISTRIBUTION',
  'MAC_APP_DISTRIBUTION',
  'MAC_INSTALLER_DISTRIBUTION',
]);

export function isCloudManagedDistribution(type, label) {
  const kind = String(type || '');
  const name = String(label || '');
  if (/MANAGED/i.test(kind) && /DISTRIBUTION/i.test(kind)) return true;
  // Portal names look like "Cloud Managed Apple Distribution" or
  // "Apple Distribution Managed". A classic "Apple Distribution: …" name
  // does not contain "managed".
  return /managed/i.test(name) && /distribution/i.test(name);
}

export function isDevelopmentType(type) {
  const kind = String(type || '');
  return DEVELOPMENT_TYPES.has(kind) || kind.endsWith('_DEVELOPMENT');
}

export function isDistributionType(type) {
  const kind = String(type || '');
  if (isCloudManagedDistribution(kind, '')) return false;
  return DISTRIBUTION_TYPES.has(kind) || (/DISTRIBUTION/.test(kind) && !/MANAGED/.test(kind));
}

export function summarizeCertificates(records) {
  const development = [];
  const distribution = [];
  const cloudManagedDistribution = [];
  for (const record of records || []) {
    const type = String(record?.certificateType || '');
    const label = String(record?.displayName || record?.name || '').trim();
    const entry = { id: record?.id || '', type, label };
    if (isCloudManagedDistribution(type, label)) cloudManagedDistribution.push(entry);
    else if (isDevelopmentType(type)) development.push(entry);
    else if (isDistributionType(type)) distribution.push(entry);
  }
  return { development, distribution, cloudManagedDistribution };
}

export function distributionEntries(summary) {
  return [...summary.distribution, ...summary.cloudManagedDistribution];
}

export function countsOf(summary) {
  return {
    development: summary.development.length,
    distribution: distributionEntries(summary).length,
    cloudManagedDistribution: summary.cloudManagedDistribution.length,
  };
}

function addedCertificates(beforeList, afterList) {
  const seen = new Set(beforeList.map((entry) => entry.id).filter(Boolean));
  return afterList.filter((entry) => !entry.id || !seen.has(entry.id));
}

function describeNewCertificates(entries) {
  if (!entries.length) return '  (new certificate id was not in the after list)';
  return entries
    .map((entry) => `  id=${entry.id || '(none)'} name=${entry.label || '(no display name)'} type=${entry.type}`)
    .join('\n');
}

/**
 * Development must not grow. Distribution may grow by one only when the
 * before count was zero (the first cloud-managed distribution certificate).
 * Returns a log line for that allowed certificate, or throws.
 */
export function assertExportCertificateCounts(before, after) {
  const errors = [];
  if (after.development.length > before.development.length) {
    errors.push(
      `development certificates ${before.development.length} -> ${after.development.length}\n` +
        describeNewCertificates(addedCertificates(before.development, after.development))
    );
  }
  const beforeDistribution = distributionEntries(before);
  const afterDistribution = distributionEntries(after);
  const increase = afterDistribution.length - beforeDistribution.length;
  const freshDistribution = addedCertificates(beforeDistribution, afterDistribution);
  if (increase > 0 && !(beforeDistribution.length === 0 && increase === 1)) {
    errors.push(
      `distribution certificates ${beforeDistribution.length} -> ${afterDistribution.length}\n` +
        describeNewCertificates(freshDistribution)
    );
  }
  if (errors.length) {
    throw new Error(
      'This export created an Apple signing certificate.\n' + errors.join('\n')
    );
  }
  if (increase === 1) return describeNewCertificates(freshDistribution);
  return '';
}

export function formatCertificateReport(summary) {
  const counts = countsOf(summary);
  const lines = [
    `development certificates: ${counts.development}`,
    `distribution certificates: ${counts.distribution}`,
    `cloud-like distribution certificates: ${counts.cloudManagedDistribution}`,
  ];
  const listed = [
    ...summary.development,
    ...summary.distribution,
    ...summary.cloudManagedDistribution,
  ];
  for (const entry of listed) {
    lines.push(`  ${entry.type} ${entry.label || '(no display name)'} ${entry.id}`);
  }
  return lines.join('\n');
}

async function listCertificates({ token, fetchImpl = fetch }) {
  const records = [];
  let url =
    'https://api.appstoreconnect.apple.com/v1/certificates' +
    '?limit=200&fields[certificates]=certificateType,displayName,serialNumber';
  for (let page = 0; page < 10 && url; page += 1) {
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      throw new Error(`App Store Connect certificates request failed (${response.status})`);
    }
    const body = await response.json();
    for (const item of body.data ?? []) {
      records.push({
        id: item.id,
        certificateType: item?.attributes?.certificateType || '',
        displayName: item?.attributes?.displayName || '',
      });
    }
    url = body.links?.next || '';
  }
  return records;
}

function readKey() {
  const keyPath = process.env.ASC_KEY_PATH;
  if (!keyPath) throw new Error('ASC_KEY_PATH is required to list certificates');
  return readFileSync(keyPath, 'utf8');
}

async function main() {
  const comparePath = process.env.CERT_COUNT_COMPARE || '';
  const snapshotPath = process.env.CERT_COUNT_SNAPSHOT || '';
  const keyId = process.env.ASC_KEY_ID;
  const issuerId = process.env.ASC_ISSUER_ID;
  if (!keyId || !issuerId) {
    throw new Error('ASC_KEY_ID and ASC_ISSUER_ID are required to list certificates');
  }
  const token = signAppStoreConnectJwt({
    keyId,
    issuerId,
    privateKeyPem: readKey(),
  });
  const summary = summarizeCertificates(await listCertificates({ token }));
  console.log(formatCertificateReport(summary));
  if (snapshotPath) writeFileSync(snapshotPath, JSON.stringify(summary));
  // No compare file: this is the before-archive log. Do not fail the job
  // because a cloud-managed certificate was not labeled as one.
  if (!comparePath) return;
  const before = JSON.parse(readFileSync(comparePath, 'utf8'));
  const allowed = assertExportCertificateCounts(before, summary);
  if (allowed) {
    console.log(`first distribution certificate is allowed:\n${allowed}`);
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
