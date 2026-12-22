# Manage GitHub repository settings

[CI][ci] checks OpenTofu formatting, initializes the locked provider and
validates the configuration without administrator credentials on pull
requests and in the merge queue.

[Repository configuration][workflow] automatically requests an apply when
a push to `main` changes `infra/github/**`, `etc/ci/repository.sh` or the
workflow itself. The `repository-admin` environment controls access to the
administrator token. Manual plans and applies run from `main`.

The [repository settings][repository] allow only rebase merging. This keeps
individual commit messages and their release trailers on `main`.
GitHub suggests updating a pull request branch only when required.
Auto-merge is available on individual pull requests once required checks
pass.
GitHub automatically deletes eligible source branches after a pull request merges.
OpenTofu enables template mode only
for repositories named exactly `template` and disables it for all other names.
OpenTofu also disables mandatory sign-off for web-based commits.
GitHub Discussions, Issues, Projects, and Wikis are disabled. Keep project
documentation in `doc/`.
The branch `main` must already exist. OpenTofu sets it as the default
without renaming the previous default branch.
Repository visibility stays under the owner’s control. OpenTofu preserves
the current visibility, including any changes made after creation.

Release immutability is unmanaged by default so projects can experiment
during setup. We recommend setting `ENFORCE_IMMUTABLE_RELEASES` to `"true"`
in the [workflow][workflow] once the release process is reliable. The
[script][script] then checks the setting during planning and enables it
on apply if needed. Setting the flag back to `"false"` stops these checks
and leaves the current GitHub setting untouched.

The script uses GitHub's GraphQL API to disable the Sponsor button and limit
pull request creation to collaborators. Applying this policy enables pull
requests if they were disabled. Past contributions alone do not grant access.

The [branch ruleset][ruleset] protects `main` against
deletion and force pushes. It requires a pull request and the
[Required check][ci] to pass. A single maintainer can merge their own
pull requests with zero approvals. Confirm that the check runs before
applying the ruleset.

## Manual repository settings

Under **Settings → General → Commits**, uncheck **Allow comments on
individual commits**. Use pull request reviews for code feedback.
Existing commit comments remain visible. The workflow cannot read or
enforce this setting.

Under **Settings → General → Archives**, keep **Include Git LFS objects
in archives** unchecked. GitHub-generated source archives should contain
only pointers for LFS files. The pinned provider and GitHub's public APIs
do not expose this setting, so the workflow cannot detect or correct drift.

Under **Settings → General → Pushes**, enable **Limit how many branches
and tags can be updated in a single push** and set **Up to** to **3**.
This limit applies to branches and tags combined. The release workflow
updates at most two per push, one release branch and one tag. Verify the
limit manually because the workflow cannot read or enforce it.

Under **Settings → General → Issues**, keep **Auto-close issues with
merged linked pull requests** checked. GitHub Issues stays disabled.
If the checkbox is hidden, verify it when Issues is next enabled.
The workflow cannot read or enforce this preference.

### Moderation

For public repositories, go to **Settings → Moderation options → Code
review limits** and select **Limit to users explicitly granted read or
higher access**. Only those users can approve pull requests or request
changes. Others can still comment. An organization-wide limit takes
precedence. Verify this manually because the workflow cannot read or
enforce it.

## Bootstrap for a single maintainer

1. Confirm that only you have write access. Review existing rules for
   `main` and remove any separate approval or code owner requirements
   that would block your own pull requests. Keep the pull request and
   required CI check protections. The [global code owner][owners] is
   `@Garbee`. Code owner approval remains optional.
2. Under **Settings → Environments**, create `repository-admin`. Select
   **Selected branches and tags**, add only the branch `main` and allow
   no tags. Disable administrator bypass. If you cannot restrict the
   environment to `main`, leave the token unset.
3. For a manual checkpoint, select yourself under **Required reviewers**
   and leave **Prevent self-review** unchecked. For unattended applies,
   leave **Required reviewers** off. In that mode, any workflow on
   `main` can request the environment and use its token without further
   approval. Review workflow, script and dependency changes before merging.
4. Create an expiring fine-grained PAT scoped to this repository with
   Administration read/write and Contents read. Store it only as the
   environment secret `REPOSITORY_ADMIN_TOKEN`. Administration write
   grants broad access, including the ability to change protections.

## Review and apply

Review the commit and target repository before merging. If you enabled
environment review, approve your own deployment from the workflow run.
Reserve the name `repository-admin-main` for this configuration.
An existing repository ruleset with that name will be adopted in full,
including changes to its bypass list. Other rulesets remain independent.

For a live preview before the first apply, enable environment review
before merging. Reject the waiting automatic run so the serialized
`plan` can run. Manually dispatch `plan` on `main`, review the result,
then dispatch `apply`. Approve each run to let it access the token.

Each apply generates and uses
a fresh saved plan, so live changes since a preview can affect the result.
The [script][script] checks the head of `main` again before applying.
If `main` has moved, review the new commit and manually dispatch `apply`
unless a newer automatic run covers it. Run `plan` again to verify that
only imports remain.

Each job starts on a fresh hosted runner. OpenTofu imports the repository
and uses the live ruleset ID only when the named ruleset exists. A manual
deletion leads to a proposed creation on the next run. Change the committed
configuration first to make a removal intentional. Removing a resource from
code stops management and leaves any existing object in GitHub. Retire it
manually after merging the change. Renaming a ruleset in GitHub leaves the
renamed copy unmanaged and causes creation under the configured name.

State and plans stay on the runner. No scheduled process applies changes.

The shared setup action installs OpenTofu, GitHub CLI and jq from the
pnpm lockfile. To validate locally without an admin token, run these
commands from the repository root.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run check:repository
```

When upgrading OpenTofu, update the pinned CLI version in `package.json`
and the required version in `infra/github/main.tf` together. Regenerate
`pnpm-lock.yaml` with `pnpm install --ignore-scripts`. OpenTofu manages
the GitHub provider separately in `infra/github/.terraform.lock.hcl`.

[workflow]: ../.github/workflows/repository.yml
[repository]: ../infra/github/main.tf
[ruleset]: ../infra/github/rulesets.tf
[ci]: ../.github/workflows/ci.yml
[script]: ../etc/ci/repository.sh
[owners]: ../.github/CODEOWNERS
