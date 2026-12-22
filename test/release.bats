#!/usr/bin/env bats

setup() {
    cd "$BATS_TEST_TMPDIR" || return 1
    git init -q -b main
    git config user.name Tester
    git config user.email test@example.org
    cp -R "$BATS_TEST_DIRNAME/../etc" .
    git commit -qm 'repo: initialize' --allow-empty
    base=$(git rev-parse HEAD)
}

preview() {
    bash etc/release/preview.sh "$@"
}

change() {
    echo "$2" >"$2"
    git add "$2"
    git commit -qm "doc: add $2" -m "$(printf 'Version-Bump: %s\nChangelog: %s' "$1" "$2")"
}

@test "server tags identify each build and preserve the preview baseline" {
    bash etc/release/tag.sh v1.2.0
    [ "$(git rev-parse 'v1.2.0^{commit}')" = "$base" ]
    change Minor shipped
    bash etc/release/tag.sh v1.10.0
    [ "$(git rev-parse 'v1.10.0^{commit}')" = "$(git rev-parse HEAD)" ]
    change Patch next
    preview --json | jq -e '.previous == "v1.10.0" and .version == "1.10.1" and .notes == ["next"]'
}

@test "reject malformed, repeated and older server versions without changing tags" {
    bash etc/release/tag.sh v1.2.3
    refs=$(git show-ref)
    for tag in v1.2 v1.2.04 v1.2.3 v1.2.2; do
        run bash etc/release/tag.sh "$tag"
        [ "$status" -ne 0 ]
    done
    [ "$refs" = "$(git show-ref)" ]
}

@test "no change, initial Patch, pre-1.0 Major and graduation" {
    preview --json | jq -e '.version == null'
    preview --graduate --json | jq -e '.version == "1.0.0"'
    change Patch fixed
    preview --json | jq -e '.candidate == "v0.0.1-rc.1"'
    change Major removed
    preview --json | jq -e '.version == "0.1.0"'
}

@test "use highest bump once, preserve notes and count abandoned RCs numerically" {
    git tag -a v1.2.3 -m "Release-Base: $base"
    git tag -a v2.0.0-rc.10 -m abandoned
    git tag -a v2.0.0-rc.9 -m abandoned
    change Patch first
    change Minor second
    preview --json | jq -e '.version == "1.3.0"'
    git commit -qm 'api: remove feature' -m $'Version-Bump: Major\nChangelog: Third\nChangelog: Fourth' --allow-empty
    refs=$(git show-ref)
    preview --json | jq -e '.candidate == "v2.0.0-rc.11" and .notes == ["first","second","Third","Fourth"]'
    run preview
    [ "$status" -eq 0 ]
    [[ $output == *"## v2.0.0"*"- Third"*"- Fourth"* ]]
    [ "$refs" = "$(git show-ref)" ]
    run preview --graduate
    [ "$status" -ne 0 ]
}

@test "cancel only the unreleased target and reject restoring a cancellation" {
    change Patch retained
    change Major dropped
    git revert --no-edit HEAD
    preview --json | jq -e '.version == "0.0.1" and .notes == ["retained"]'
    git revert --no-edit HEAD
    run preview --json
    [ "$status" -ne 0 ]
}

@test "revert of a shipped change can carry its own bump" {
    change Minor shipped
    git tag -a v1.0.0 -m "Release-Base: $(git rev-parse HEAD)"
    git revert --no-edit HEAD
    git commit --amend --no-edit --trailer 'Version-Bump: Major' --trailer 'Changelog: Remove shipped feature'
    preview --json | jq -e '.version == "2.0.0"'
}

@test "walk previous tags for picks on a separate hotfix branch" {
    git tag -a v1.0.0 -m "Release-Base: $base"
    change Minor deferred
    change Patch fix
    first=$(git rev-parse HEAD)
    change Patch another
    second=$(git rev-parse HEAD)
    git switch -qc hotfix "$base"
    git cherry-pick "$first"
    git tag -a v1.0.1 -m "Release-Base: $base
Previous-Release: v1.0.0
Cherry-Picked: $first $(git rev-parse HEAD)"
    git cherry-pick "$second"
    git tag -a v1.0.2 -m "Release-Base: $base
Previous-Release: v1.0.1
Cherry-Picked: $second $(git rev-parse HEAD)"
    git switch -q main
    preview --json | jq -e '.previous == "v1.0.2" and .version == "1.1.0" and .notes == ["deferred"]'
}

@test "reject invalid stable metadata and malformed commit trailers" {
    git commit -qm 'api: fix bug' -m 'Version-Bump: Patch' --allow-empty
    run preview
    [ "$status" -ne 0 ]
    git tag -a v1.2.3 -m 'No release metadata'
    run preview
    [ "$status" -ne 0 ]
    [[ $output == *"Release-Base"* ]]
}

@test "ignore tooling and consolidate runtime dependency notes" {
    echo '{"devDependencies":{"tool":"1.0.0"}}' >package.json
    git add package.json
    git commit -qm 'deps: add tooling'
    preview --json | jq -e '.version == null'
    for version in 1.0.0 1.0.1; do
        printf '{"dependencies":{"runtime":"%s"}}\n' "$version" >package.json
        git commit -qam 'deps: update runtime'
    done
    preview --json | jq -e '.version == "0.0.1" and .notes == ["Update runtime dependencies."]'
}

@test "workflow outputs stay empty without changes and support graduation" {
    export GITHUB_OUTPUT="$BATS_TEST_TMPDIR/outputs"
    preview --github
    [ "$(cat "$GITHUB_OUTPUT")" = $'version=\ncandidate=' ]
    : >"$GITHUB_OUTPUT"
    GRADUATE=true preview --github
    [ "$(cat "$GITHUB_OUTPUT")" = $'version=1.0.0\ncandidate=v1.0.0-rc.1' ]
}

@test "infer a Patch for a transitive runtime lockfile update" {
    echo '{"dependencies":{"app":"1.0.0"}}' >package.json
    cat >pnpm-lock.yaml <<'YAML'
lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      app:
        specifier: 1.0.0
        version: 1.0.0
packages:
  app@1.0.0: {resolution: {integrity: sha512-AAAA}}
  lib@1.0.0: {resolution: {integrity: sha512-AAAA}}
snapshots:
  app@1.0.0:
    dependencies:
      lib: 1.0.0
  lib@1.0.0: {}
YAML
    git add package.json pnpm-lock.yaml
    git commit -qm 'repo: initialize'
    git tag -a v1.0.0 -m "Release-Base: $(git rev-parse HEAD)"
    sed 's/lib@1.0.0/lib@1.0.1/g;s/lib: 1.0.0/lib: 1.0.1/g' pnpm-lock.yaml >updated
    mv updated pnpm-lock.yaml
    git commit -qam 'deps: upgrade runtime'
    preview --json | jq -e '.version == "1.0.1" and .changes[0].inferred'
}
