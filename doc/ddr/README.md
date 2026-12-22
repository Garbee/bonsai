# Dependency Decision Records

We use Dependency Decision Records (DDRs) to ensure that only authorized
dependencies are used in this system. Each DDR explains why we need a
dependency, how we intend to use it, and which licenses we reviewed.

DDRs also help us minimize our reliance on third parties. Before adding a
package, check whether approved dependencies already provide the capabilities
we need. Prefer reuse when it meets the requirements. If a new package
overlaps with an approved one, document the gap and explain why we need both
or which package the new one will replace.

## Before adopting a dependency

Run `pnpm ddr list` from the repository root to check for an existing decision.
A dependency is authorized for the use described in its DDR when the record
has both `status: accepted` and `license_review: approved`.

If no approval covers the proposed use, create a DDR before adopting the
dependency.

```sh
pnpm ddr new "Use <package>"
```

Complete the [DDR template](template.md.j2). Document the alternatives and
link the license inventory for the reviewed version. Include the package
itself, its transitive dependencies at every level, and any bundled or
vendored code. This inventory is the baseline for future updates.

## Updating an approved dependency

**Updates are automatically authorized for the approved use when the license
tree is unchanged and no unauthorized license is introduced.** No new DDR or
separate approval is needed in that case.

Compare the candidate version's full license tree with the approved inventory.
A version bump alone does not change the license tree. Check which components
are present, how they depend on one another, and the license terms for each.

| What changed? | What to do |
| --- | --- |
| Only version numbers changed. The components, dependency paths, and licenses are unchanged. | Proceed under the existing approval. |
| A component or dependency path was added or removed, or a license changed. | Review the changes and record approval in the DDR before updating, even if all licenses were previously authorized. |
| A license is unknown or unauthorized, including on a transitive dependency. | Hold the update until the license is verified and authorized or the affected component is removed and the resulting tree is reviewed. |

For example, a package can keep its MIT license while a dependency several
levels down switches to GPL-3.0-only. That update requires review even though
the top-level license stayed the same.
