---
name: github-actions
description: >-
  Use this skill whenever creating, editing, or reviewing GitHub Actions
  workflows (.github/workflows/*), local composite or custom actions
  (.github/actions/*), reusable workflows, or related CI configuration.
---

# GitHub Actions Workflows

`zizmor` (`--strict-collection --persona=auditor`) deterministically enforces
schema validity and security hardening rules. Do not duplicate its checks
manually; run it as the baseline gate and focus authoring and review effort on
the rules below that `zizmor` does **not** cover.

## Before You Start

Inspect existing `.github/workflows/` (including
`.github/workflows/actions.lock` if present), `.github/actions/`,
`.github/zizmor.yml`, and `package.json` (or equivalent task runner) to match
repository runner versions, local setup actions, and check scripts.

## Rules Beyond `zizmor`

Apply every rule below when creating, editing, or reviewing workflows and local
actions:

### Naming & Clarity
- **Every job** must have an explicit, descriptive `name:`.
- **Stable matrix job names:** Give every matrix entry a stable logical label
  in the matrix data (e.g., `name: linux-x64`, `name: macos-arm64`) separate
  from the runner image, and interpolate that label into the job `name:` (e.g.,
  `name: Test (${{ matrix.name }})`). Never bake runner image names or OS
  versions into matrix job names so runner upgrades do not churn required
  status checks.
- **Every step that accepts `name:`** (every `uses:` and `run:` step, in both
  workflows and composite actions) must have a clear, concise, imperative
  `name:` (e.g., `Check out repository`, `Set up repository tools`, `Run checks`).
- **Every composite action** must have a meaningful `description:` alongside its
  `name:`.

### Runners & Timeouts
- **Pin GitHub-hosted `runs-on:` to explicit OS versions** (e.g.,
  `ubuntu-26.04`, `ubuntu-24.04`), never floating `*-latest` tags.
  `ubuntu-slim` is allowed because it has no versioned pin.
- **Prefer `ubuntu-slim` for light, fast work:** Use `ubuntu-slim` for as much
  lightweight, non-containerized work as possible (linting, commit checks,
  `zizmor`, metadata/API automation, fast tests). Use a pinned full runner only
  when a job needs Docker (`container:`, `services:`, or Docker actions),
  heavier compute/memory, pre-installed VM tooling, or >15 minutes.
- **Keep pinned runner versions consistent** across full-VM jobs in the
  repository unless a job has a documented reason to differ.
- **Set `timeout-minutes:`** on every job with a tight upper bound (standard
  runners default to 360 minutes; `ubuntu-slim` enforces a hard 15-minute cap,
  so never set `timeout-minutes` above `15` on `ubuntu-slim`).

### Triggers & Required Checks
- **Manual recovery (`workflow_dispatch:`):** Add `workflow_dispatch:` to every
  standalone workflow that can be re-run manually — especially `schedule:` and
  anything targeting `pull_request:` — so dropped events or GitHub outages
  never leave PRs or automation stuck.
- **Dispatch-safe expressions & guards:** When a `pull_request` or
  `merge_group` workflow includes `workflow_dispatch:`, verify that `if:`
  conditions, `concurrency.group`, and event-payload expressions work when
  `github.event.pull_request` is null (for example, resolving `base`/`head`
  SHAs from an input or the dispatched branch's PR/default branch instead of
  passing empty strings). Give every `workflow_dispatch:` input a
  `description:` and the narrowest `type:` (`choice`, `boolean`, `string`,
  `number`).
- **Merge queue compatibility:** Required checks must trigger on both
  `pull_request:` and `merge_group: { types: [checks_requested] }`, and any
  commit-range expressions must handle both payloads (`pull_request.base.sha` vs
  `merge_group.base_sha`).
- **Avoid `push:`:** Do not use `push:` by default; prefer `pull_request:`,
  `merge_group:`, `schedule:`, or `workflow_dispatch:`. Only use `push:` as a
  last resort when no other trigger solves the problem, always with explicit
  filters (`branches:` / `tags:` and `paths:` where applicable) and a comment
  explaining why it is needed.
- **Path filter safety:** Do not put `paths:` / `paths-ignore:` directly on a
  workflow whose job is a required status check unless skipped runs are handled
  by an always-triggered gate job.
- **Scheduled triggers (`schedule:`):** Pick a non-zero, non-round minute
  (avoid `:00`, `:15`, `:30`, `:45`) to reduce scheduling congestion, and note
  UTC/DST behavior if tied to a local timezone.

### Concurrency Semantics
- **Namespace `concurrency.group` by workflow** so unrelated workflows cannot
  cancel or block each other.
- **Protect non-superseding runs:** Never enable `cancel-in-progress: true` for
  `merge_group`, `schedule`, default-branch pushes, releases, or deployments.
  Only cancel superseding runs such as `pull_request`.

### Checkout Depth & Artifacts
- **Use `fetch-depth: 0` only when needed** (commit ranges, merge bases, tag
  history, or git-history secret scans); leave shallow (`1`) for working-tree
  checks.
- **Require explicit `retention-days:`** on every uploaded artifact, set to a
  reasonable duration — default to `3` unless a longer window is justified.
- **Use `archive: false`** (`actions/upload-artifact` v7+ /
  `actions/download-artifact` v8+) so uploads are single binaries or
  pre-compressed archives rather than double-zipped by GitHub. Bundle
  multi-file outputs into a compressed archive first (never upload `.` or
  `.git`), omit `with.name` (ignored when `archive: false` — the filename
  becomes the artifact name), and give each file a clear, unique filename to
  match when downloading.

### Job & Step Structure
- **Prefer step-level concurrency** (`background: true` with `id:`/`wait:`/
  `wait-all:`/`cancel:`, or `parallel:`) when independent checks share the same
  runner, checkout, and tool setup. Stay within the 10-background-step-per-job
  limit and explicitly `wait:` or `cancel:` when steps depend on ordering or
  background services.
- **Split into separate jobs** only when checks need different runners,
  permissions, environments, timeouts, or independent UI reruns.
- **Keep secrets off the filesystem:** Avoid writing raw secrets into config
  files on disk (e.g., `.npmrc`, `.netrc`, credential files). When a tool
  requires a config entry, write an env-var placeholder using single quotes so
  it is not expanded to disk (e.g., `'//registry.npmjs.org/:_authToken=${NPM_AUTH_TOKEN}'`),
  and pass the secret via `env:` only on the specific step(s) that need it.
  This keeps credentials step-scoped without needing filesystem cleanup between
  steps.
- **Reuse local setup actions and repo scripts** instead of duplicating install
  steps across workflows.

### Expressions, Matrices & Shell Hygiene
- **Explicit `${{ }}` on every `if:`:** Always wrap `if:` expressions in
  `${{ ... }}` (e.g., `if: ${{ github.event_name == 'pull_request' }}`) rather
  than relying on implicit evaluation, so interpolated expressions are always
  visually consistent.
- **Cancellation-aware conditions:** Do not write `if: ${{ always() }}` when
  you mean `if: ${{ !cancelled() }}` (since `always()` still runs after
  cancellation). When gating on `needs:` that may skip, check `needs.*.result`
  explicitly.
- **Matrix diagnostics:** Consider `strategy.fail-fast: false` when seeing all
  platform/version failures together matters more than stopping early.
- **Shell safety:** Actions runs Linux/macOS `run:` steps with
  `bash -eo pipefail` (without `-u`), so guard unset variables (`set -u` or
  `${VAR:?}`) and double-quote variable expansions (`"$VAR"`).
- **Extract complex shell logic:** Move scripts with >10 lines, branching,
  loops, or git plumbing into standalone files (e.g., `etc/ci/*.sh`) covered by
  `shellcheck`, `shfmt`, and tests.
- **CI installs:** Use frozen lockfiles and `--ignore-scripts` (e.g.,
  `pnpm install --frozen-lockfile --ignore-scripts`) unless lifecycle scripts
  are explicitly required.
- **Use workflow lockfiles (`.github/workflows/actions.lock`):** Reference
  actions in workflows by version tag (e.g., `actions/checkout@v7` or full
  semver) and lock direct and transitive dependencies (including remote actions
  inside `$/` same-repo actions) in `.github/workflows/actions.lock` via
  `pnpm run actions:lock` (or `pnpm exec gh-actions-lock`) instead of manually
  resolving annotated tags and SHAs. Never edit `actions.lock` by hand;
  regenerate it whenever workflow `uses:` entries change and verify sync
  (`pnpm run actions:verify` or `pnpm run actions:verify:local`). External
  reusable workflows (`jobs.<id>.uses`) and standalone composite action
  definitions (`.github/actions/*/action.yml`) are not covered directly by
  `actions.lock` and remain pinned per `zizmor`.
- **Config-only `zizmor` suppressions:** Never use inline
  `# zizmor: ignore[...]` comments in workflows or actions. Place any justified
  false-positive suppression in `.github/zizmor.yml` only, scoped as narrowly
  as possible with a comment explaining why it is safe.

## Creating or Editing a Workflow

1. Confirm the trigger events, whether the workflow is a required check, and
   whether existing local actions or repo scripts cover setup/checks.
2. Author the workflow following the rules above (see
   [Patterns & Snippets](./references/patterns.md) for templates and commands).
3. Run the validation commands below and fix every finding.

## Reviewing a Workflow

1. Run the validation commands below first so `zizmor` and shell linters report
   everything they detect automatically. Note whether online `zizmor` mode ran.
2. Review the diff against every section in **Rules Beyond `zizmor`** above.
3. Report findings grouped by severity (`High`, `Medium`, `Low`, `Info`) with
   exact `file:line` references, concrete impact, and a minimal fix (see
   [Patterns & Snippets](./references/patterns.md#review-output-format)).

## Validation

```bash
# Repository standard check (shellcheck, shfmt, bats, zizmor --strict-collection --persona=auditor)
pnpm run check

# Verify action lockfile sync when .github/workflows/actions.lock is present
pnpm run actions:verify:local
# Or full online verification:
pnpm run actions:verify

# Optional online zizmor audit (adds remote checks skipped in default offline mode)
GH_TOKEN="$(pnpm exec gh auth token)" pnpm exec zizmor --strict-collection --persona=auditor .
```

## References

- [Patterns & Snippets](./references/patterns.md) — Named-step workflow
  template, concurrency table, `background: true` / `parallel:` examples,
  `gh-actions-lock` commands, `if:` lifecycle patterns, and review format.
