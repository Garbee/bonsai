---
name: commit
description: Create a local Git commit or draft a commit message using this repository's release trailer rules. Use when the user requests a commit or commit message.
---

# Commit changes

## Select the changes

Inspect `git status --short`, `git diff --cached`, `git diff`, and relevant
untracked files. For a message-only request, use the requested diff and
leave the index and history untouched.

For a commit, stage only the requested paths or hunks. Preserve unrelated
staged and unstaged work. If unrelated changes are already staged, use
`git commit --only -- <paths>` only when the entire working-tree contents
of those paths belong in the commit. For mixed hunks, isolate the intended
snapshot in a temporary index or clarify ambiguous scope.

Review the exact diff to be committed for accidental files and secrets.
Check whitespace with `git diff --cached --check` against the intended
index and run checks relevant to the change.

## Write the message

### Subject

Use `<area>: <imperative summary>`. Choose a short, stable component name.
Add a second prefix only when it clarifies the scope, as in
`release: promotion: preserve candidate metadata`. Use lowercase except
for proper nouns and acronyms. Omit the trailing period. Aim for 50
characters. **Never exceed 60 characters**, including prefixes and spaces.

### Body

Separate the body from the subject with a blank line. Wrap body lines at
60 characters. Describe the existing behavior in the present tense,
explain why it matters, and state the solution in the imperative.
A trivial internal change can use the subject alone.

### Release trailers

Follow [Commit trailers](../../../doc/commit-trailers.md). For this
repository’s default release unit, omit `[unit]` prefixes.

- For internal work with no user-facing impact, omit both release trailers.
- For user-facing changes, choose the highest applicable bump. Use `Major`
  for breaking changes, `Minor` for compatible features or deprecations,
  and `Patch` for compatible fixes.
- After a blank line, put one `Version-Bump` and one or more `Changelog`
  entries together in the final paragraph. Write each note on one line
  for end users. Include migration instructions for breaking changes.

```text
config: avoid hangs on empty configuration files

The parser waits for input when the file is empty.
Return the defaults immediately so startup can proceed.

Version-Bump: Patch
Changelog: Use default settings when the configuration file is empty
```

For dependency-only updates, let automation infer runtime patches unless
an explicit override is appropriate. Development-only updates need no bump.
For native reverts, keep Git's full target line and isolate the pure revert.
Git's generated `Revert "..."` subject is acceptable within 60 characters.
If longer, write a shorter `area: revert ...` subject.
Check stable release history per the linked guide. Omit both trailers when
cancelling an unreleased change and classify shipped reversions by user impact.

## Verify the result

Check the full subject and each body line against the 60-character
limit. Keep trailers unwrapped and preserve the exact Git-generated
revert reference even when it exceeds 60 characters. For a draft-only
request, return the message and stop.

Commit with hooks enabled. Resolve failures within scope and review any
changed files before retrying. Verify the result with `git show --stat HEAD`
and `git status --short`. Run `pnpm check:commits <base> HEAD` when the
base and full history are available. For an initial commit, use
`bash etc/git/validate.sh HEAD` to check the stored message.

Report the short hash, subject, checks and any remaining changes. Amend,
rewrite history or push only when requested.
