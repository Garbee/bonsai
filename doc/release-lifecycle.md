# Release lifecycle

Follow this workflow independently for each release unit. See
[Versioning and releases][overview] for unit definitions and branch names.

| Event | Action |
| --- | --- |
| Monday through Friday at 7 PM Eastern or manual request | Evaluate eligibility and cut an RC if a new train is due. |
| Unrelated change on `main` during QA | Leave the active train alone. |
| Revert of an unreleased change in the candidate | Block promotion immediately; apply single-unit reverts automatically and require human safety confirmation for cross-unit reverts. |
| Explicit request for a compatible fix from `main` | Cherry-pick the selected fix onto the release branch. |
| Release branch changes | Immediately validate the new tree and build a replacement RC if eligible. |
| QA approves the current RC | Rebuild and verify artifacts with the stable version, tag the exact commit, and publish. |
| Manual request to abandon an active train | Before stable tagging, abandon the train and return deferred changes to the next evaluation. |
| Publication succeeds or the train is abandoned | CI deletes the unit's remote release branch and preserves all tags. |
| A published release needs an isolated hotfix | Create a fresh patch branch from the unit's latest published stable tag. |

## Start a train

Run the weekday check in `America/New_York`, observing daylight saving time
and including weekday holidays. The manual trigger runs the same evaluation
at any time. The schedule evaluates every unit. In a multi-unit repository,
manual requests select the target unit. Serialize operations within each
unit so simultaneous triggers cannot create competing trains or duplicate
tags. Apply the following steps independently to each unit.

1. If a train is active, resume any unfinished operation or skip the run.
   New commits on `main` wait for the next train unless selected for
   stabilization. An unchanged candidate needs no new build.
2. With no active train, inspect the validated tip of `main` and the published
   release history. [Calculate the next version][versions] before starting a build.
   Skip the run if no release is due.
3. Create the unit's release branch at that tip and **freeze the version**.
   Build the first RC using the existing integration checks.

## Stabilize the release

Only automation updates the release branch. Keep incomplete work behind
feature flags on `main`. Never merge the release branch back into `main`.

- When a native revert lands on `main`, check whether the target is an
  unreleased change included in the candidate, even by cherry-pick. If so,
  invalidate the RC and block promotion immediately. Apply single-unit
  reverts automatically. For cross-unit reverts, pause for human safety
  confirmation through the resolution pull request workflow below before
  updating the release branch. Leave unrelated reverts for the next train.
- For other fixes, first merge into `main`, then explicitly request the
  cherry-pick by its original commit ID and target unit. Accept only
  compatible bug fixes (`Patch`) and internal no-bump fixes (such as build,
  test, or packaging fixes). Defer features (`Minor`) and breaking changes
  (`Major`) to a future train. Apply this rule to reverts of previously
  shipped changes too.
- Block promotion while a change is pending. If a cherry-pick conflicts or
  requires cross-unit safety confirmation, automation opens a temporary
  resolution branch and pull request targeting the release branch carrying
  the original `main` commit ID. A human resolves conflicts or confirms
  safety on that pull request; once validated and approved, automation
  applies the resolved commit to the release branch and records
  `Cherry-Picked: <orig> <pick>`. Closing or cancelling the pull request
  drops an optional fix and unblocks promotion; if a required revert cannot
  be applied safely, abandon the train instead. Publishing a cross-unit
  change in one unit leaves the original commit eligible in other units.
- After each successful branch update, supersede the previous RC and
  immediately evaluate the result, even outside the weekday schedule.
  If all release-worthy changes disappear, abandon the train automatically.
  Otherwise validate the updated tree and publish a replacement RC as soon
  as validation passes. Keep the frozen version even if the highest bump
  decreases. An explicit `1.0.0` transition remains a reason to release.
- Maintainers can also manually abandon an active train at any time before
  stable tagging (for example, if a reverted `Major` change leaves only a
  `Patch`, QA rejects the candidate, or the team wants to start a `1.0.0`
  train). Abandonment deletes the remote release branch, preserves RC tags,
  and leaves deferred changes eligible for the next regular evaluation.

## Handle urgent fixes and hotfixes

Merge the fix into `main` first. If the current train can safely ship,
request the fix on that train and expedite QA.

For an isolated hotfix, use the manual emergency patch workflow, even
when no train is active. A unit must have at least one published stable tag
to use this workflow. Verify the selected commits are compatible with the
unit's **latest published stable tag**. If a train is active, abandon it and
complete branch cleanup before starting the patch train. Deferred changes
remain eligible for the next regular evaluation.

Create a fresh release branch from that tag for the next patch version
and cherry-pick only the selected commits from `main`. An emergency patch
may include multiple compatible `Patch` and internal no-bump commits,
provided at least one selected commit produces a `Patch` bump for the unit.
Reject `Minor` and `Major` commits (including breaking reverts of shipped
changes). For example, after publishing `backend@v1.2.0`, create
`release/backend/1.2.1` from `backend@v1.2.0`. Follow the usual validation,
RC, QA, publication, and cleanup steps.

## Number and promote candidates

Use immutable annotated tags. Take the highest numeric RC counter ever
tagged for that unit and version and add one, starting at 1. Include
abandoned trains. If `v1.2.0-rc.2` was abandoned, the next candidate for
`1.2.0` is `v1.2.0-rc.3`. Never move, delete, or reuse a published tag.

QA approves a specific RC for all members of one unit. Before promotion,
verify that it is the latest validated RC at the branch tip with no pending
fixes, no applicable reverts on `main`, and no applicable reverts queued or
in flight in the merge queue. Rebuild the unit's artifacts from that exact
commit with the [stable version embedded][artifacts] and verify artifact integrity and
the embedded version **before** creating and pushing the immutable stable
tag. Once the stable tag exists on that exact commit, publish the verified
artifacts.

Creating the stable tag marks the train's included commits as **released**
and freezes the release branch against further reverts or cherry-picks, even
while publication is in progress or retrying. Retry failed publication using
the same tag and commit. Resume only unfinished steps. A stable tag awaiting
publication blocks the next train for that unit until publication succeeds.

## Delete the release branch

Run a CI cleanup action as the final step after all artifacts for the unit
are published successfully or the train is abandoned. Keep the branch
while QA or publication is pending, even if the stable tag already exists.

Under the unit's release lock, delete only the completed train's remote
branch after verifying its tip still matches the expected commit. Preserve
all annotated tags. Treat an absent branch as success. If deletion fails,
retry cleanup on the next scheduled or manual run without rebuilding or
republishing. Never delete a branch that has since been assigned to a new
train.

## Example train

```text
main                                      release/1.2.0
  A  Add JSON output (Minor)
  B  Fix config parsing (Patch) --------> B   v1.2.0-rc.1
  C  Add color output (Minor)
  D  Revert A --------------------------> D'  v1.2.0-rc.2
  E  Fix config timeout (Patch) --------> E'  v1.2.0-rc.3
                                              QA approves E' → v1.2.0
```

The revert of A is automatic. The fix E is requested explicitly. B keeps the
train eligible at its frozen version. The stable notes include B and E.
The next evaluation considers C for `v1.3.0` and skips D and E because their
effects already shipped.

## Validation and CI reuse

Use one implementation of the [commit metadata rules][commits] across all stages.

1. **Local commit:** Configure a `commit-msg` hook for immediate syntax and
   pairing feedback.
2. **Pull request:** Run lightweight metadata checks on each update, including
   revert references and dependency classification.
3. **Merge queue:** Validate the final commit history against current `main`
   and each unit's latest stable tags before linting, building, and testing
   affected packages and consumers. Preserve individual commits and trailers
   with rebase or fast-forward integration. Revalidate invalidated queue
   entries before merging. Promotion checks for queued or in-flight
   applicable reverts so tagging does not race a revert pull request.
4. **Release:** Reuse successful queue checks when all inputs to the check
   match, including shared code, resolved dependencies, check configuration,
   and build environment. Run shared checks once for identical inputs.
   Skip duplicate integration runs on push to `main` and at tagging.
   Validate changed release trees and rerun checks
   whose results are missing or no longer applicable. Verify commit metadata
   separately because identical trees can have different commit messages.

Build each RC and its stable release with their respective versions. Reuse
the approved tree's validation for the stable rebuild and run lightweight
artifact checks before tagging and publication.

[overview]: versioning.md
[versions]: version-calculation.md
[artifacts]: version-calculation.md#version-strings-in-artifacts
[commits]: commit-trailers.md
