#!/usr/bin/env bats

setup() {
    cd "$BATS_TEST_TMPDIR" || return 1
    export GITHUB_REPOSITORY=example/template
    export MOCK_RELEASES="$PWD/releases"
    mkdir bin releases
    export PATH="$PWD/bin:$PATH"
    cat >bin/gh <<'SH'
#!/usr/bin/env bash
set -eu
case "$1 $2" in
    'api graphql') echo "${QUEUE:-0}" ;;
    'api repos/'*) cat "$MOCK_RELEASES/${2##*/}" ;;
    'release create')
        [[ ${FAIL_UPLOAD:-false} == false ]] || exit 1
        digest=$(sha256sum "$4" | cut -d' ' -f1)
        jq -n --arg name "${4##*/}" --arg digest "sha256:$digest" \
            '{draft:false,assets:[{name:$name,digest:$digest}]}' >"$MOCK_RELEASES/$3"
        ;;
    *) exit 2 ;;
esac
SH
    chmod +x bin/gh
    git init --bare -q remote
    git init -q -b main repo
    cd repo || return 1
    git config user.name Tester
    git config user.email test@example.org
    git remote add origin ../remote
    cp -R "$BATS_TEST_DIRNAME/../etc" .
    mkdir doc
    echo 'Template' >README.md
    echo 'Guide' >doc/versioning.md
    echo '{"name":"fixture","private":true,"scripts":{"check":"test -s README.md"}}' >package.json
    pnpm install --ignore-scripts --no-frozen-lockfile
    git add README.md doc package.json pnpm-lock.yaml
    git commit -qm 'repo: initialize'
    git tag -a v1.1.0 -m "Release-Base: $(git rev-parse HEAD)"
    git push -q origin main --tags
}

change() {
    echo "$2" >"doc/$2"
    git add doc
    git commit -qm "doc: add $2" -m "$(printf 'Version-Bump: %s\nChangelog: %s' "$1" "$2")"
}

train() {
    export RUNNER_TEMP GITHUB_OUTPUT
    RUNNER_TEMP=$(mktemp -d "$BATS_TEST_TMPDIR/job.XXXXXX")
    GITHUB_OUTPUT=$RUNNER_TEMP/out
    git push -q origin main || return 1
    OPERATION=$1 CANDIDATE=${2:-} COMMITS=${3:-} bash etc/release/prepare.sh || return 1
    [[ -e $GITHUB_OUTPUT ]] || return 0
    if grep -qx build=true "$GITHUB_OUTPUT"; then
        bash etc/release/build.sh || return 1
    fi
    bash etc/release/finish.sh
}

@test "stabilize and promote the documented train while deferring unrelated changes" {
    change Minor A
    first=$(git rev-parse HEAD)
    change Patch B
    train evaluate
    change Minor C
    train stabilize
    [ "$(git tag -l 'v1.2.0-rc.*')" = v1.2.0-rc.1 ]
    git revert --no-edit "$first"
    run train promote v1.2.0-rc.1
    [ "$status" -ne 0 ]
    train stabilize
    change Patch E
    train stabilize v1.2.0-rc.2 "$(git rev-parse HEAD)"
    run train promote v1.2.0-rc.2
    [ "$status" -ne 0 ]
    QUEUE=1 run train promote v1.2.0-rc.3
    [ "$status" -ne 0 ]
    train promote v1.2.0-rc.3
    [ "$(git rev-parse 'v1.2.0^{commit}')" = "$(git rev-parse 'v1.2.0-rc.3^{commit}')" ]
    [ -z "$(git ls-remote origin 'refs/heads/release/*')" ]
    [ "$(tar -xOzf "$RUNNER_TEMP/train/docs-v1.2.0.tar.gz" VERSION)" = 1.2.0 ]
    git for-each-ref --format='%(contents)' refs/tags/v1.2.0 | grep -Fx 'Release-Notes: ["B","E"]'
    bash etc/release/preview.sh --json | jq -e '.notes == ["C"] and .version == "1.3.0"'
}

@test "abandonment preserves tags and isolates a compatible emergency patch" {
    change Minor feature
    feature=$(git rev-parse HEAD)
    train evaluate
    train abandon v1.2.0-rc.1
    git show-ref --verify refs/tags/v1.2.0-rc.1
    run train hotfix '' "$feature"
    [ "$status" -ne 0 ]
    change Patch fix
    train hotfix '' "$(git rev-parse HEAD)"
    git show 'v1.1.1-rc.1:doc/fix'
    run git show 'v1.1.1-rc.1:doc/feature'
    [ "$status" -ne 0 ]
}

@test "publication failure keeps the stable tag frozen until a digest-matched retry" {
    change Patch fix
    train evaluate
    FAIL_UPLOAD=true run train promote v1.1.1-rc.1
    [ "$status" -ne 0 ]
    stable=$(git rev-parse refs/tags/v1.1.1)
    run train abandon v1.1.1-rc.1
    [ "$status" -ne 0 ]
    train promote v1.1.1-rc.1
    [ "$stable" = "$(git rev-parse refs/tags/v1.1.1)" ]
    [ -z "$(git ls-remote origin 'refs/heads/release/*')" ]
}

@test "a revert of the only bump abandons the branch without reusing its tag" {
    change Patch fix
    train evaluate
    git revert --no-edit HEAD
    train stabilize
    [ -z "$(git ls-remote origin 'refs/heads/release/*')" ]
    change Patch next
    train evaluate
    git show-ref --verify refs/tags/v1.1.1-rc.2
    run train abandon v1.1.1-rc.1
    [ "$status" -ne 0 ]
    git show-ref --verify refs/remotes/origin/release/1.1.1
}

@test "cleanup refuses a release branch advanced after planning" {
    change Patch fix
    train evaluate
    change Patch newer
    export RUNNER_TEMP GITHUB_OUTPUT
    RUNNER_TEMP=$(mktemp -d "$BATS_TEST_TMPDIR/cleanup.XXXXXX")
    GITHUB_OUTPUT=$RUNNER_TEMP/out
    CANDIDATE=v1.1.1-rc.1 OPERATION=abandon bash etc/release/prepare.sh
    git push -q origin HEAD:refs/heads/release/1.1.1
    run bash etc/release/finish.sh
    [ "$status" -ne 0 ]
    [[ $output == *"Release branch changed"* ]]
    [ "$(git ls-remote origin refs/heads/release/1.1.1 | cut -f1)" = "$(git rev-parse HEAD)" ]
}
