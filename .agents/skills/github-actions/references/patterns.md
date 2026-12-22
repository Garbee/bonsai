# Patterns & Snippets

Concrete patterns for the rules in [SKILL.md](../SKILL.md) that `zizmor` does
not enforce.

## Baseline Workflow Template

Every job and every `uses:` / `run:` step has an explicit `name:`, lightweight
jobs use `ubuntu-slim` (full VMs pin an explicit version like `ubuntu-26.04`,
never `*-latest`), `timeout-minutes` is bounded, action references use clean
tags backed by `.github/workflows/actions.lock`, `workflow_dispatch:` enables
manual recovery on dropped events (with a fallback when
`github.event.pull_request` is null), and concurrency cancels only superseding
PR runs:

```yaml
name: CI

on:
  pull_request:
  merge_group:
    types: [checks_requested]
  workflow_dispatch:
    inputs:
      base_branch:
        description: Base branch for commit-range checks (defaults to the repository default branch)
        type: string
        required: false

permissions:
  contents: read

concurrency:
  group: ci-${{ github.event.pull_request.number || github.run_id }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  required:
    name: Required
    runs-on: ubuntu-slim
    timeout-minutes: 10
    steps:
      - name: Check out repository
        uses: actions/checkout@v7
        with:
          fetch-depth: 0
          persist-credentials: false
      - name: Set up repository tools
        uses: $/.github/actions/setup
      - name: Check proposed commits
        background: true
        env:
          BASE_SHA: ${{ github.event.pull_request.base.sha || github.event.merge_group.base_sha }}
          HEAD_SHA: ${{ github.event.pull_request.head.sha || github.event.merge_group.head_sha || github.sha }}
          BASE_BRANCH: ${{ inputs.base_branch || github.event.repository.default_branch }}
        run: |
          set -u
          base="${BASE_SHA:-origin/$BASE_BRANCH}"
          pnpm run check:commits "$base" "$HEAD_SHA"
      - name: Run repository checks
        background: true
        run: pnpm run check
```

To recover a stuck PR check on a same-repo branch, dispatch against the PR's
head branch so the check run attaches to its head commit:

```bash
pnpm exec gh workflow run ci.yml --ref <pr-branch>
```

## Concurrency Table

| Workflow type | Recommended `group` | `cancel-in-progress` |
| --- | --- | --- |
| PR + merge queue + dispatch CI | `ci-${{ github.event.pull_request.number \|\| github.run_id }}` | `${{ github.event_name == 'pull_request' }}` |
| Scheduled / manual audit | `security-${{ github.ref }}` | `false` |
| Release / deployment | `release-<unit>` | `false` |

## Step-Level Concurrency

Use `background: true` with `id:` / `wait:` / `wait-all:` / `cancel:` for
services or staggered steps, or `parallel:` for independent steps that must all
finish before the next step (limit: 10 concurrent background steps per job):

```yaml
steps:
  - name: Check out repository
    uses: actions/checkout@v7
    with:
      persist-credentials: false

  - parallel:
      - name: Lint shell scripts
        run: pnpm run check:shell
      - name: Run shell tests
        run: pnpm run test:shell

  - name: Run final check
    run: pnpm run zizmor
```

Note that the `parallel:` wrapper itself does not take a `name:`, while every
`uses:` and `run:` step inside it does.

## Managing Action Lockfiles

Keep readable tags in workflow YAML and let `.github/workflows/actions.lock`
lock direct and transitive action dependencies (including remote actions inside
`$/` local actions) to immutable commit SHAs. Never edit `actions.lock` by
hand:

```bash
# Generate or update .github/workflows/actions.lock after changing workflow uses:
pnpm run actions:lock

# Re-resolve and advance moved refs (e.g., branches or floating tags):
pnpm run actions:relock

# Verify lockfile sync (offline structural check, or full online verification):
pnpm run actions:verify:local
pnpm run actions:verify
```

When onboarding partial semver refs (e.g., `@v7`), `gh-actions-lock` narrows
them to the highest matching full semver tag (e.g., `v7.0.1`) automatically.
Note: `actions.lock` does not cover external reusable workflows
(`jobs.<id>.uses`) or standalone composite action files
(`.github/actions/*/action.yml`). Keep those pinned per `zizmor`.

## Lifecycle `if:` Conditions

- Cleanup after pass or failure (but **not** cancellation):
  ```yaml
  if: ${{ !cancelled() }}
  ```
- Gate job that tolerates legitimately skipped upstream jobs while still failing
  on upstream failure or cancellation:
  ```yaml
  if: ${{ !cancelled() && !contains(needs.*.result, 'failure') && !contains(needs.*.result, 'cancelled') }}
  ```

## Stable Matrix Job Names

Store a stable logical label (e.g., `name`) alongside the runner image in the
matrix data and use that label in the job `name:` so upgrading `runner` does
not rename required status checks:

```yaml
jobs:
  test:
    name: Test (${{ matrix.name }})
    runs-on: ${{ matrix.runner }}
    timeout-minutes: 15
    strategy:
      fail-fast: false
      matrix:
        include:
          - name: linux-x64
            runner: ubuntu-26.04
          - name: macos-arm64
            runner: macos-15
```

## Step-Scoped Secrets Without Filesystem Writes

Keep secret values out of config files on disk by storing an env-var
placeholder (single-quoted so the shell writes the literal placeholder) and
binding the secret only in the `env:` block of the step that needs it:

```yaml
- name: Configure registry auth placeholder
  run: printf '%s\n' '//registry.npmjs.org/:_authToken=${NPM_AUTH_TOKEN}' >> .npmrc

- name: Publish package
  env:
    NPM_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
  run: pnpm publish --no-git-checks
```

Subsequent steps never see `NPM_AUTH_TOKEN` and no filesystem cleanup is
needed between steps.

## Uploading & Downloading Artifacts

Always set `retention-days:` (default `3`) and `archive: false` so uploads are
single binaries or already-compressed files. Because `archive: false` uploads a
single file and ignores `with.name`, the filename itself is the artifact name:

```yaml
- name: Package build outputs
  run: tar -czf dist-linux-amd64.tar.gz -C dist .

- name: Upload build archive
  uses: actions/upload-artifact@v7
  with:
    path: dist-linux-amd64.tar.gz
    archive: false
    retention-days: 3
```

Downstream jobs using `actions/download-artifact` (v8+) reference the exact
uploaded filename (`name: dist-linux-amd64.tar.gz`).

## Review Output Format

Report automated check results first, then manual findings grouped from highest
to lowest severity:

```markdown
### Summary
- Scope reviewed: `<paths>`
- Automated checks: `pnpm run check` (<pass/fail>); online `zizmor` (<ran/skipped>)

### Findings

#### [Severity] Short title — `path/to/workflow.yml:L12-L18`
- **Impact:** Concrete failure mode or operational/maintainability issue.
- **Recommendation:** Minimal YAML or script fix.
```

Severity guide:
- **High:** Broken merge-queue/required-check behavior, cancellation hazards on
  releases/merge groups, out-of-sync or hand-edited
  `.github/workflows/actions.lock`, writing raw secrets to config files on disk
  instead of env-var placeholders with step-scoped `env:`, unguarded failure
  modes, inline `# zizmor: ignore[...]` comments, or unjustified/broad
  suppressions in `.github/zizmor.yml`.
- **Medium:** Unfiltered or unjustified `push:` trigger, missing
  `workflow_dispatch:` on a standalone (especially `pull_request`) workflow,
  `workflow_dispatch:` that breaks on null `github.event.pull_request.*`
  fields, matrix job names tied to runner versions instead of stable matrix
  data, missing `timeout-minutes`, `timeout-minutes` above `15` on
  `ubuntu-slim`, floating `*-latest` runners, `always()` vs `!cancelled()`
  bugs, wrong `fetch-depth`, missing `retention-days:` or missing
  `archive: false` on artifact uploads (or `with.name` / multi-file `path:`
  misuse with `archive: false`), manual SHA pinning in workflows where
  `actions.lock` should be used, or pinned runner version drift across
  workflows.
- **Low:** Missing job or step `name:`, missing composite action `description:`,
  bare `if:` expressions missing `${{ ... }}`, full VM runner used where
  `ubuntu-slim` suffices, top-of-the-hour cron times, duplicated setup, or
  inline shell logic that belongs in a linted script.
- **Info:** Optional improvements such as `background: true` / `parallel:`
  opportunities.
