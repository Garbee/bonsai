# Version calculation and Git history

Calculate each unit's version independently from its release history and
[commit trailers][commits]. See [Versioning and releases][overview] for unit
definitions and tag names.

## Read the release tags

Each unit's annotated tags are its release record. Stable tags can point outside
`main` after stabilization. Record the following fields in each RC tag
and copy them into the corresponding stable tag. In the [example train][train],
the final candidate records the following metadata, using full commit IDs
in place of the placeholders.

```text
Release-Base: <B>
Previous-Release: v1.1.0
Cherry-Picked: <D> <D'>
Cherry-Picked: <E> <E'>
```

- `Release-Base` is the last commit of the contiguous history from `main`
  included in this release. Emergency patches inherit the previous stable
  base, even when the stable tag points to a different commit.
- `Previous-Release` names the unit's preceding published stable tag, or its
  configured lockstep split baseline for the first post-split release. Omit
  it for the first release of a unit with no inherited baseline. RC tags
  never advance the stable baseline.
- Each `Cherry-Picked` entry maps an original commit on `main` to the
  corresponding release commit. Include all picks for the current train,
  including reverts and human-resolved conflict commits. Follow previous
  stable tags (including across a configured lockstep split baseline) to
  find earlier picks.

## Select changes for the release

For a regular train, start after the last published stable release's (or
configured split baseline's) `Release-Base` and end at the selected tip of
`main`. For the first release of a new unit with no inherited baseline,
evaluate commits starting from when the unit exists through that tip
(consistent with per-commit dependency graph evaluation). Select only
changes affecting the unit, including shared inputs. Exclude original IDs
that this unit already shipped by cherry-pick, including across consecutive
emergency patches.

For an emergency train, start with an empty set of new changes. Add the
current train's picks once, resolve cancellations, and classify dependency
changes. Use the same effective changes for release notes and eligibility.

## Apply the highest bump

**Highest active bump wins** (`Major` > `Minor` > `Patch`). Apply it once to
the previous stable version, starting from `0.0.0` if none exists. During
`0.x.y` development, both `Major` and `Minor` produce `0.(x+1).0`.

| Previous stable | Active bumps at train creation | Target |
| --- | --- | --- |
| None | Patch | `0.0.1` |
| None | Minor or Major | `0.1.0` |
| `0.3.7` | Major | `0.4.0` |
| `1.2.3` | Patch, Patch | `1.2.4` |
| `1.2.3` | Minor, Patch | `1.3.0` |
| `1.2.3` | Major, Minor | `2.0.0` |
| Any | None or all cancelled | No release |

The manual workflow can explicitly target `1.0.0` before the first stable
public contract, even with no active bump. Keep this target through QA fixes
until publication or explicit cancellation. Abandoning that train for an
emergency patch cancels the override.

## Version strings in artifacts

Keep the project's own release version out of tracked source. Use `0.0.0`
where a manifest requires a version field. Reserve it for local development.
Dependency versions, toolchain pins, and documentation examples are allowed.
Strip the unit prefix and leading `v` so `backend@v1.2.0-rc.2` embeds `1.2.0-rc.2`
and `v1.2.0` embeds `1.2.0`. Runtime reporting, including `--version` and
telemetry, reads the embedded value.

## Release notes

For each unit, automation selects commits, resolves reverts and cherry-picks,
and supplies explicit and inferred entries to [`git-cliff`][git-cliff]
for rendering. Configure it to accept the [commit trailer format][commits]. Each RC
previews the cumulative changes since the previous stable release, limited
to that train. Publish the approved candidate's entries under the stable
version.

[overview]: versioning.md
[commits]: commit-trailers.md
[train]: release-lifecycle.md#example-train
[git-cliff]: https://web.archive.org/web/20261028080416/https://git-cliff.org/docs/
