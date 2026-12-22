# Run the single-unit release example

Run `pnpm exec bats test/train.bats` to exercise the [example train][train]
in disposable repositories. The tests push to a local bare Git repository
and substitute a local command for GitHub Releases. They need no GitHub
credentials. The [local preview][preview] remains read-only.

## Enable a sandbox repository

Use a separate repository with a protected `main` branch. The example
publishes real GitHub Releases when enabled. The artifact contains the
tracked README, the `doc/` tree and a `VERSION` file. Check that these
files are suitable for the repository's audience before enabling it.

1. Configure the `release-qa` environment with required reviewers and
   restrict it to `main`. An environment name alone does not require review.
2. Require CI on `main`. Allow the automation to create annotated `v*`
   tags and manage `release/*` branches. Reserve those references for the
   example. Existing stable tags must follow the [release metadata][history]
   format and existing publication history must be complete.
3. Set the repository Actions variable `RELEASE_EXAMPLE` to `enabled`.
   Remove the variable to stop future runs from writing. Run all manual
   operations from `main`.

## Exercise the workflows

| Workflow | How to use it |
| --- | --- |
| [Release candidate][candidate] | Choose `evaluate` to start a train or reconcile the existing candidate. It also runs at 7:07 PM Eastern on weekdays, following daylight saving time. Choose `graduate` for the first 1.0.0 release. |
| [Stabilize release][stabilize] | Pushes to `main` check for reverts. For a requested fix, supply the exact current RC tag and space-separated full commit IDs from `main` in application order. |
| [Promote release][promote] | Supply the exact RC tag. Review the prerelease archive, notes and requested fixes before approving the environment. A busy merge queue blocks promotion. Retry after it clears. |
| [Release cleanup][cleanup] | Supply the latest RC tag. Choose `abandon` before stable tagging or `cleanup` to retry deletion after successful publication. Both preserve tags. |
| [Release candidate][candidate] | For an isolated hotfix, finish or abandon any active train, then choose `hotfix` with the full commit IDs. Include at least one Patch. |

All four workflows call the [same train workflow][controller]. The
example runs the repository checks in a detached worktree, creates the
[documentation archive][archive] from the exact commit, and verifies its
embedded version. It publishes RCs as prereleases and rebuilds the archive
with the stable version after QA approval. The digest recorded on the
annotated tag must match the uploaded asset before cleanup.

If publication fails after tagging, rerun `evaluate` for an RC or promote
the same RC again for a stable release. The automation reconstructs the
archive and checks the recorded digest before retrying. A conflicting
existing asset or a partial draft needs manual inspection. Never move a tag.

## Scope

This example assumes one release unit and a single writer. It uses the
documentation archive instead of a project-specific package publisher.
A cherry-pick conflict stops the run without updating the remote branch.
Resolve the change on `main` and request a compatible fix, or abandon the
train if a required revert cannot be applied safely. Automated resolution
PRs, persistent pending-fix tracking and cross-unit coordination remain
outside the example. Queue and branch checks occur before the push and
cannot lock GitHub's merge queue across that push.

[train]: release-lifecycle.md#example-train
[preview]: versioning.md#preview-the-next-release
[history]: version-calculation.md#read-the-release-tags
[candidate]: ../.github/workflows/candidate.yml
[stabilize]: ../.github/workflows/stabilize.yml
[promote]: ../.github/workflows/promote.yml
[cleanup]: ../.github/workflows/cleanup.yml
[controller]: ../.github/workflows/_train.yml
[archive]: ../etc/release/archive.sh
