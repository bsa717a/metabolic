# Versioning & Releases

Metabolic uses [Release Please](https://github.com/googleapis/release-please) to manage
versions, the changelog, Git tags, and GitHub Releases automatically from
[Conventional Commit](https://www.conventionalcommits.org/) messages. Versioning starts at
**0.1.0**.

- **Config:** [`release-please-config.json`](../release-please-config.json) — single Node
  package at the repo root, package name `metabolic`, tags prefixed with `v`, changelog and
  GitHub Releases enabled.
- **Manifest:** [`.release-please-manifest.json`](../.release-please-manifest.json) — tracks
  the current version (`0.1.0`).
- **Workflow:** [`.github/workflows/release-please.yml`](../.github/workflows/release-please.yml)
  — runs on every push to `main`, then **auto-merges** the release PR it just
  opened (or the one already open) and publishes the tag / GitHub Release
  (and kicks Deploy when no PAT is configured). The PR number comes from the
  release-please output. A label search is not used, because that index lags
  the PR this job just created.

## One-time GitHub settings (repository owner must verify)

Release Please opens, approves, and merges pull requests on your behalf. In the GitHub
repository:

**Settings → Actions → General → Workflow permissions:**

1. Select **Read and write permissions**.
2. Check **Allow GitHub Actions to create and approve pull requests**.

**Settings → General → Pull Requests:**

1. Check **Allow auto-merge**.

Without these, the workflow runs but cannot create or auto-merge the release pull request.

> These are account/repo settings that can only be changed in the GitHub UI — they are not
> something a workflow file can grant.

### Optional: `RELEASE_PLEASE_TOKEN`

Add a fine-grained PAT (contents + pull requests on this repo) as the
`RELEASE_PLEASE_TOKEN` Actions secret. Then Release Please PRs are authored by your
account (CI runs without a maintainer “approve workflow” click) and the merge push
naturally re-triggers Deploy. Without the secret, the workflow still auto-merges using
`GITHUB_TOKEN` and explicitly dispatches `release-please` + `Deploy`.

## Normal release flow

1. A feature or fix pull request is merged into `main` (using a Conventional Commit title,
   squash-merged so the commit message matches the title).
2. Release Please opens — or updates — a **release pull request** titled like
   `chore(main): release metabolic 0.2.0`.
3. As more `feat:` / `fix:` PRs land, changes **accumulate** in that release PR and its
   proposed version and changelog update automatically.
4. In that same run — or on a later push if the PR body did not change — the PR is
   **approved and merged automatically**. `--auto` waits for required checks when
   the repository allows auto-merge; otherwise the workflow merges immediately.
   Release Please then:
   - bumps the `version` in the root `package.json`,
   - finalizes the `CHANGELOG.md` entry,
   - creates the Git tag (e.g. `v0.2.0`),
   - publishes the corresponding **GitHub Release**.

Nothing is published to npm. You do not need to open or merge the release PR by hand.

When that release commit's **Deploy** workflow succeeds, Deploy reads that
commit's message (push and `workflow_dispatch` both) and dispatches
**iOS TestFlight** and **Android Play** with `--ref main` and
`release_sha` set to the deployed commit. `gh workflow run --ref` does
not accept a raw SHA. A listener on Deploy's completion does not start,
because release-please merges with `GITHUB_TOKEN`. They upload to TestFlight and the Play
internal track only. They do not submit for App Review and they do not promote
a Play track. Other pushes to `main` deploy the web app and do not build the
stores. Store marketing versions are `1.0.x` (one patch above the latest
approved App Store version, or the higher version already uploaded). They are
not the release-please version.

### How commits map to versions (starting from 0.1.0)

| Merged change | New version |
| ------------- | ----------- |
| `fix: ...`    | `0.1.0` → `0.1.1` |
| `feat: ...`   | `0.1.0` → `0.2.0` |
| `feat!: ...` (or a `BREAKING CHANGE:` footer) | `0.1.0` → `1.0.0` |

`chore:`, `docs:`, `refactor:`, and `test:` commits do not by themselves trigger a release.

## About the monorepo package manifests

This is an npm **workspaces** monorepo with three manifests:

- `package.json` (root) — **the single source of the application version**; Release Please
  manages this one.
- `client/package.json` and `server/package.json` — **private, unpublished** workspace
  packages. They are not the application version and are intentionally **not** synchronized
  by Release Please. Their `version` fields are internal and can be left as-is.

If a future need arises to stamp the same version into the workspace manifests (e.g. for a
build artifact), they can be added to the Release Please config as additional packages or
`extra-files`. That is deliberately out of scope for the initial setup to keep a single,
unambiguous version source.

## Do not edit versions by hand

Application versions, tags, the changelog, and releases are owned by Release Please. See
[`CONTRIBUTING.md`](../CONTRIBUTING.md) for commit conventions.
