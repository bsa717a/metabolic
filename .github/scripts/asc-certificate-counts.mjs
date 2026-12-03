#!/usr/bin/env node
/**
 * Count Apple development and distribution certificates, and require a
 * cloud-managed distribution certificate before export.
 *
 * Cloud signing reuses the newest cloud-managed certificate. Apple creates
 * another only when a signing request arrives within 90 days of expiration:
 * https://developer.apple.com/help/account/certificates/cloud-managed-certificates/
 * The private key stays in Apple's cloud (TN3161). A local CSR, which is what
 * `-allowProvisioningUpdates` does on an empty keychain, is a different path
 * and shows up here as a new DEVELOPMENT or DISTRIBUTION certificate.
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

export function countsOf(summary) {
  return {
    development: summary.development.length,
    distribution: summary.distribution.length,
    cloudManagedDistribution: summary.cloudManagedDistribution.length,
  };
}

export const CLOUD_CERT_SETUP = [
  'No cloud-managed Apple Distribution certificate is visible on this team.',
  'This run will not export. Exporting without one can create a certificate.',
  'Apple reuses the newest cloud-managed certificate and creates a replacement only when a signing request arrives within 90 days of expiration:',
  'https://developer.apple.com/help/account/certificates/cloud-managed-certificates/',
  'Derek or Hub, once, as Account Holder or Admin on team 8FG8V9P49A:',
  '1. On a Mac with Xcode 13 or later, use a login keychain that has no Apple Distribution identity for this team. A local distribution identity makes Xcode sign on that Mac instead of in the cloud (same help page, "Configure for local signing").',
  '2. Archive Master Metabolic and choose Distribute App, App Store Connect, Automatically manage signing. That Organizer workflow is cloud signing (WWDC21 session 10204, https://developer.apple.com/videos/play/wwdc2021/10204/).',
  '3. In Certificates, Identifiers & Profiles, confirm a certificate whose name contains "Cloud Managed" and "Distribution".',
  '4. The Actions secret ASC_KEY_ID must be an Admin API key. Account Holder and Admin can cloud sign. A Developer key fails with "Cloud signing permission error"; do not work around that by putting a .p12 on the runner.',
].join('\n');

export function assertCloudCertificatePresent(summary) {
  if (summary.cloudManagedDistribution.length < 1) {
    throw new Error(CLOUD_CERT_SETUP);
  }
}

export function assertNoNewSigningCertificates(before, after) {
  const grew = [];
  if (after.development.length > before.development.length) {
    grew.push(`development ${before.development.length} -> ${after.development.length}`);
  }
  if (after.distribution.length > before.distribution.length) {
    grew.push(`distribution ${before.distribution.length} -> ${after.distribution.length}`);
  }
  if (after.cloudManagedDistribution.length > before.cloudManagedDistribution.length) {
    grew.push(
      `cloud-managed distribution ${before.cloudManagedDistribution.length} -> ${after.cloudManagedDistribution.length}`
    );
  }
  if (grew.length) {
    throw new Error(
      `This run created an Apple signing certificate (${grew.join('; ')}). ` +
        'Development and distribution certificates must not increase. ' +
        'Cloud-managed distribution certificates must not increase either; Apple rotates those only near expiration.'
    );
  }
}

export function formatCertificateReport(summary) {
  const counts = countsOf(summary);
  const lines = [
    `development certificates: ${counts.development}`,
    `distribution certificates: ${counts.distribution}`,
    `cloud-managed distribution certificates: ${counts.cloudManagedDistribution}`,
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
  if (!comparePath) {
    assertCloudCertificatePresent(summary);
    return;
  }
  const before = JSON.parse(readFileSync(comparePath, 'utf8'));
  assertNoNewSigningCertificates(before, summary);
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
