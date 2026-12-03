import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/**
 * Which release PR to auto-merge.
 *
 * release-please's `pr` output is the PR this run created or updated. It is
 * empty when the open release PR's body did not change. Listing open pulls
 * with the REST API (not `gh pr list --label`) still finds that PR. The
 * label search uses GitHub's search index, which lags the PR this job just
 * opened — that is why release 0.47.1 (#412) stayed open.
 */
export function selectReleasePullRequest({ actionNumber, openPulls = [] } = {}) {
  const raw = String(actionNumber ?? '').trim();
  if (/^[0-9]+$/.test(raw)) {
    const number = Number(raw);
    if (Number.isSafeInteger(number) && number > 0) return number;
  }
  for (const pull of openPulls) {
    const labels = pull?.labels || [];
    const pending = labels.some((label) => {
      const name = typeof label === 'string' ? label : label?.name;
      return name === 'autorelease: pending';
    });
    if (!pending) continue;
    const number = Number(pull.number);
    if (Number.isSafeInteger(number) && number > 0) return number;
  }
  return null;
}

function main() {
  const openPulls = process.env.OPEN_PULLS_PATH
    ? JSON.parse(readFileSync(process.env.OPEN_PULLS_PATH, 'utf8'))
    : [];
  const pulls = Array.isArray(openPulls) ? openPulls : [];
  const selected = selectReleasePullRequest({
    actionNumber: process.env.RELEASE_PR,
    openPulls: pulls,
  });
  if (selected == null) return;
  process.stdout.write(String(selected));
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
