# Versioning and releases

We follow [Semantic Versioning 2.0.0][semver] with trunk-based development.
All changes land on `main`. A **release unit** is one or more deliverables
that share a version, release train, and QA approval. Automation maintains
**at most one active train per unit**. Each release branch lasts until
publication or abandonment. Units can stabilize and publish independently.

These guides describe the target workflow. The template includes
[`git-cliff`][git-cliff], [local Git hooks][git-config], [CI][ci], and
[scheduled security checks][security]. The checks currently cover the
default release unit. Release planning supports the default
unit and root pnpm dependencies. The [release example][example] can
publish a documentation archive when explicitly enabled. Merge queue
enforcement and multi-unit planning remain to be configured.

## Run the foundation checks

Run `pnpm install --frozen-lockfile` in the main checkout to install tools
and configure Git. Use Git with support for configuration-based hooks.
Run `git hook list commit-msg` to verify that Git lists `trailers`.

- `pnpm check` runs ShellCheck, shfmt, Bats, and Zizmor.
- `pnpm check:commits origin/main HEAD` checks each proposed commit's
  trailers and native reverts, checks whitespace, and scans the range
  for secrets. Fetch the full history before running this command.
- `pnpm check:security` scans all fetched history for secrets, audits
  workflows, and runs `pnpm audit`. The security workflow also runs
  each Tuesday at 09:23 UTC and accepts manual runs.

Select the `Required` job in the ruleset for `main` when enabling the
merge queue. Pull requests run [validation][validate] for the proposed
commits and repository checks. Merge groups and manual runs also lint
affected packages and run [builds and tests][build]. To retry manually,
dispatch CI on the branch to check. Set `base_branch` if the comparison
branch differs from the default.

Run `pnpm actions:lock` after changing action references. Commit the
generated lockfile with the workflow changes. The Zizmor script checks
lockfile coverage locally before auditing workflows, including the tagged
pnpm action inside the shared setup action.

## Validate a workspace locally

```sh
PACKAGES=$(pnpm --silent run ci:affected origin/main)
export PACKAGES
pnpm run ci:packages lint build test test:integration
```

Selection includes the root, changed pnpm packages and their transitive
consumers. A shared file outside packages, a manifest or lockfile change
in any intermediate commit, or an empty range selects the full workspace.
Builds include workspace prerequisites. Each package opts into a task by
defining the corresponding script in its manifest. CI reports tasks with
no matching scripts. This selection controls validation only.

The reusable build workflow checks out the caller's commit. Supplying
`version` sets `BUILD_VERSION` and requires a build script, files under
the repository's `dist/` directory and a root `verify:build` script that
checks the embedded version against `BUILD_VERSION`. It uploads the verified
archive for three days and returns its SHA-256 digest. Ordinary CI runs
leave `version` empty and do not upload artifacts.

## Draft a server release

Run [Draft server release][release] in GitHub Actions on `main`. Enter a
version newer than the last stable tag, without the `v` prefix. For example,
`1.2.3` creates `v1.2.3`. After a successful Linux x64 build, the workflow
pushes the annotated tag for the selected commit and attaches the `server`
binary to a draft with empty release notes. The tag is visible immediately.
Review the draft and publish it manually when ready.

## Preview the next release

Run `pnpm release:preview` on a complete checkout with tags to calculate
the next version and preview notes locally. This command is read-only.

- Use `pnpm release:preview --json` to inspect the base, changes, review
  items, version, candidate tag, and notes.
- Use `--graduate` to preview the first 1.0.0 release, even with no active bump.
- Review inferred runtime updates and trailerless reverts of shipped
  changes. The preview does not check PR approvals or active trains.

The preview treats the latest annotated stable tag as the baseline.
Keep the [release metadata][versions] intact, including links to earlier
stable tags. Runtime inference compares the root package manifest and
its production dependency tree in the pnpm lockfile. Use explicit trailers
for changes in other packages or ecosystems.

## Guides

- [Commit trailers][commits] explains how to write commit messages, classify
  reverts and dependency updates, and scope changes to multiple units.
- [Version calculation][versions] shows how to read tag history, determine
  the next version, embed it in artifacts, and generate release notes.
- [Release lifecycle][lifecycle] covers starting a train, stabilizing a
  candidate, shipping a hotfix, validating builds, and publishing a release.

## Choose what ships together

With no configuration, the entire repository is one release unit. Keep this
default for a single package or for packages that always ship together.
A release of a unit versions and publishes all its members together, even
when only one member changed.

| Repository | Example grouping | What QA approves |
| --- | --- | --- |
| Single package | `app` | One candidate for the app |
| Lockstep monorepo | `api`, `worker`, and `web` together | One candidate for all three |
| Independent monorepo | `api`, `worker`, and `web` separately | One candidate per package |
| Mixed monorepo | `backend` contains `api` and `worker`. `web` ships separately. | One backend candidate and a separate web candidate |

For multiple units, give each a unique, stable ID and assign every
deliverable to exactly one unit. Restrict unit IDs to lowercase letters,
digits, hyphens, and underscores, starting with a letter or digit (never
`/`, `@`, `[`, `]`, whitespace, or SemVer-shaped strings) so branch names,
tags, and `[unit]` scopes cannot collide. Map source paths, shared inputs,
and workspace dependencies to their consumers. A shared library can affect
several units even if it has no published artifact of its own.

| Git reference | Repository default | Named unit `backend` |
| --- | --- | --- |
| Release branch | `release/1.2.0` | `release/backend/1.2.0` |
| Release candidate (RC) | `v1.2.0-rc.1` | `backend@v1.2.0-rc.1` |
| Stable tag | `v1.2.0` | `backend@v1.2.0` |

The guides use the default names unless stated otherwise. With
multiple units, use `release/<unit>/X.Y.Z` and `<unit>@vX.Y.Z` with the
usual RC suffix. Scope every counter, release operation, and history lookup
to that unit. If splitting an existing lockstep repository, record the last
common stable tag in the unit configuration as the starting baseline for
each unit that inherits its history. Continue Semantic Versioning from that
baseline tag's version, and allow `Previous-Release`, prior cherry-pick
exclusions, and revert shipped-status lookups to follow that baseline into
the legacy unprefixed `v*` tags. Keep the existing tags intact.

### Identify affected units

For each commit, follow the changed paths and dependency graph **at that
commit** through direct and transitive consumers. Evaluating per-commit
graphs keeps merge-queue validation and later release evaluation consistent
when dependencies change over time. Use this information for two decisions.

- **Validation:** Check affected packages, their dependents, and applicable
  integration tests. A shared toolchain change can require checks across
  the repository without triggering any releases. If the affected set is
  uncertain, widen validation to all units.
- **Publication:** Calculate bumps only for units with release-worthy
  changes. When a unit incorporates a changed internal runtime dependency
  into its artifact, infer a Patch and a note unless its own trailers
  specify the impact. Dependencies consumed from live workspace source
  (such as `workspace:*`) follow this internal runtime dependency rule even
  if the dependency is also published separately. For a separately published
  dependency pinned to a registry version, evaluate the consumer when it
  adopts the update. Publishing a library alone does not release every
  consumer. Count each change once per unit.

For example, a fix confined to `worker` in the mixed repository can trigger
a backend patch that ships both `api` and `worker`. If `web` has no affected
inputs, skip its checks and leave its release branch and QA approval alone.

[commits]: commit-trailers.md
[versions]: version-calculation.md
[lifecycle]: release-lifecycle.md
[git-cliff]: https://web.archive.org/web/20261028080416/https://git-cliff.org/docs/
[git-config]: ../etc/git/config
[semver]: https://web.archive.org/web/20261210131908/https://semver.org/spec/v2.0.0.html
[ci]: ../.github/workflows/ci.yml
[security]: ../.github/workflows/security.yml
[validate]: ../.github/workflows/_validate.yml
[build]: ../.github/workflows/_build.yml
[release]: ../.github/workflows/release.yml
[example]: release-example.md
