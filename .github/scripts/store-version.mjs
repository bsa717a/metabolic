/**
 * Marketing versions for TestFlight and the Play internal track.
 *
 * These are the App Store / Play version (1.0.x). They are not the web
 * release-please version (0.47.x). The next version is one patch above the
 * latest approved App Store version, unless a higher version was already
 * uploaded and is still the open train — then we stay on that version and
 * only the build number / versionCode moves. A manual override must be
 * strictly above the latest approved version.
 *
 * Build numbers are separate. Callers pass the highest number the store
 * has already accepted; this module will not go backwards from it.
 */

export const KNOWN_APPROVED_IOS_VERSION = '1.0.1';
export const KNOWN_UPLOADED_IOS_BUILD = 19;
export const KNOWN_UPLOADED_ANDROID_VERSION_CODE = 6;

const APPROVED_APP_STORE_STATES = new Set([
  'READY_FOR_SALE',
  'PENDING_DEVELOPER_RELEASE',
  'PENDING_APPLE_RELEASE',
  'PROCESSING_FOR_APP_STORE',
  'PREORDER_READY_FOR_SALE',
  'READY_FOR_DISTRIBUTION',
  'REPLACED_WITH_NEW_VERSION',
  'REMOVED_FROM_SALE',
  'DEVELOPER_REMOVED_FROM_SALE',
]);

export function isApprovedAppStoreState(state) {
  return APPROVED_APP_STORE_STATES.has(state);
}

export function parseStoreVersion(value) {
  const raw = String(value ?? '').trim();
  if (!/^[0-9]+(\.[0-9]+){1,2}$/.test(raw)) return null;
  const parts = raw.split('.').map((part) => Number(part));
  const [major, minor, patch = 0] = parts;
  if (parts.some((part) => !Number.isSafeInteger(part))) return null;
  return { major, minor, patch };
}

export function formatStoreVersion(version) {
  return `${version.major}.${version.minor}.${version.patch}`;
}

export function compareStoreVersions(left, right) {
  if (left.major !== right.major) return left.major - right.major;
  if (left.minor !== right.minor) return left.minor - right.minor;
  return left.patch - right.patch;
}

export function maxStoreVersion(values) {
  let best = null;
  for (const value of values) {
    const parsed = typeof value === 'string' || typeof value === 'number'
      ? parseStoreVersion(value)
      : value;
    if (!parsed) continue;
    if (!best || compareStoreVersions(parsed, best) > 0) best = parsed;
  }
  return best;
}

export function nextPatch(version) {
  return { major: version.major, minor: version.minor, patch: version.patch + 1 };
}

/**
 * @param {object} options
 * @param {string[]} options.approved Versions Apple has already approved.
 * @param {string[]} [options.present] Every version string already on ASC or Play.
 * @param {string} [options.explicit] Manual override. Empty means automatic.
 * @param {string} [options.knownApprovedFloor] Never treat the approved train as older than this.
 */
export function nextMarketingVersion({
  approved = [],
  present = [],
  explicit,
  knownApprovedFloor = KNOWN_APPROVED_IOS_VERSION,
} = {}) {
  const approvedMax = maxStoreVersion(
    knownApprovedFloor ? [...approved, knownApprovedFloor] : approved
  );
  if (!approvedMax) {
    throw new Error('no approved App Store version found; refusing to guess a marketing version');
  }
  const aboveApproved = nextPatch(approvedMax);
  const presentMax = maxStoreVersion(present);
  const automatic = presentMax && compareStoreVersions(presentMax, aboveApproved) > 0
    ? presentMax
    : aboveApproved;

  const raw = explicit === undefined || explicit === null ? '' : String(explicit).trim();
  if (raw !== '') {
    const chosen = parseStoreVersion(raw);
    if (!chosen) {
      throw new Error('marketing version must look like 1.0.2');
    }
    if (compareStoreVersions(chosen, approvedMax) <= 0) {
      throw new Error(
        `marketing version ${raw} is not above the latest approved version ${formatStoreVersion(approvedMax)}`
      );
    }
    return raw;
  }
  return formatStoreVersion(automatic);
}

export function splitAppStoreVersions(records) {
  const approved = [];
  const present = [];
  for (const record of records || []) {
    const version = String(record?.version ?? '').trim();
    if (!parseStoreVersion(version)) continue;
    present.push(version);
    if (isApprovedAppStoreState(record.state)) approved.push(version);
  }
  return { approved, present };
}

const PLAY_RELEASE_NAME = /^(\d+(?:\.\d+){1,2})(?: \(\d+\))?$/;

export function versionNamesFromPlayTracks(tracks) {
  const names = [];
  for (const track of tracks || []) {
    for (const release of track.releases || []) {
      const match = PLAY_RELEASE_NAME.exec(String(release?.name ?? '').trim());
      if (match) names.push(match[1]);
    }
  }
  return names;
}

export function highestPlayVersionCode(tracks) {
  let max = 0;
  for (const track of tracks || []) {
    for (const release of track.releases || []) {
      for (const code of release.versionCodes || []) {
        const value = Number(code);
        if (Number.isSafeInteger(value) && value > max) max = value;
      }
    }
  }
  return max;
}

export function nextPlayVersionCode(tracks, explicit, options = {}) {
  const floor = options.floor ?? 1;
  const max = highestPlayVersionCode(tracks);
  const minimum = Math.max(max + 1, floor);
  if (minimum > 2_000_000_000) {
    throw new Error('no versionCode left under 2000000000');
  }
  const raw = explicit === undefined || explicit === null ? '' : String(explicit).trim();
  if (raw !== '') {
    if (!/^[0-9]+$/.test(raw)) {
      throw new Error('version_code must be a positive integer');
    }
    const code = Number(raw);
    if (!Number.isSafeInteger(code) || code < 1 || code > 2_000_000_000) {
      throw new Error('version_code must be an integer from 1 to 2000000000');
    }
    if (code < minimum) {
      throw new Error(
        max > 0
          ? `version_code ${code} is not higher than the highest version code already on Play (${max})`
          : `version_code must be an integer >= ${floor}`
      );
    }
    return code;
  }
  return minimum;
}

/**
 * Pure decision used by both store workflows once the store APIs have been read.
 * Web release-please versions are not an input.
 */
export function resolveStoreVersions({
  approvedVersions = [],
  presentVersions = [],
  iosBuildNumbers = [],
  playTracks = [],
  explicitMarketingVersion,
  explicitBuildNumber,
  explicitVersionCode,
  platform,
  nextBuildNumber,
}) {
  if (platform !== 'ios' && platform !== 'android') {
    throw new Error('PLATFORM must be ios or android');
  }
  const playNames = versionNamesFromPlayTracks(playTracks);
  const marketingVersion = nextMarketingVersion({
    approved: approvedVersions,
    present: [...presentVersions, ...playNames],
    explicit: explicitMarketingVersion,
  });

  if (platform === 'ios') {
    const numeric = iosBuildNumbers
      .map((value) => Number(String(value).trim()))
      .filter((value) => Number.isSafeInteger(value) && value > 0);
    const highest = numeric.reduce((max, value) => Math.max(max, value), 0);
    if (highest < KNOWN_UPLOADED_IOS_BUILD) {
      throw new Error(
        `App Store Connect builds only reached ${highest}; expected at least ${KNOWN_UPLOADED_IOS_BUILD}. Refusing to guess the next build.`
      );
    }
    const buildNumber = nextBuildNumber(iosBuildNumbers, {
      explicit: explicitBuildNumber,
      floor: KNOWN_UPLOADED_IOS_BUILD + 1,
    });
    return { marketingVersion, buildNumber };
  }

  const highestCode = highestPlayVersionCode(playTracks);
  if (highestCode < KNOWN_UPLOADED_ANDROID_VERSION_CODE) {
    throw new Error(
      `Play version codes only reached ${highestCode}; expected at least ${KNOWN_UPLOADED_ANDROID_VERSION_CODE}. Refusing to guess the next versionCode.`
    );
  }
  const versionCode = nextPlayVersionCode(playTracks, explicitVersionCode, {
    floor: KNOWN_UPLOADED_ANDROID_VERSION_CODE + 1,
  });
  return { marketingVersion, versionCode };
}
