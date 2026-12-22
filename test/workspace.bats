#!/usr/bin/env bats

setup() {
    cd "$BATS_TEST_TMPDIR" || return 1
    git init -q -b main
    git config user.name Tester
    git config user.email test@example.org
    ci="$BATS_TEST_DIRNAME/../etc/ci"
    echo '{"name":"root","private":true}' >package.json
    printf 'packages:\n  - "packages/*"\n' >pnpm-workspace.yaml
    mkdir -p packages/{app,lib,mid,other}
    echo '{"name":"lib","scripts":{"build":"touch built"}}' >packages/lib/package.json
    echo '{"name":"mid","dependencies":{"lib":"workspace:*"}}' >packages/mid/package.json
    echo '{"name":"app","dependencies":{"mid":"workspace:*"},"scripts":{"build":"test -f ../lib/built && touch built","test":"exit 1"}}' >packages/app/package.json
    echo '{"name":"other","scripts":{"build":"exit 1"}}' >packages/other/package.json
    git add .
    git commit -qm base
    all='[".","packages/app","packages/lib","packages/mid","packages/other"]'
}

@test "select transitive consumers and exclude unrelated packages" {
    touch packages/lib/change
    git add .
    git commit -qm change
    run bash "$ci/affected.sh" HEAD^
    [ "$status" -eq 0 ]
    [ "$output" = '[".","packages/app","packages/lib","packages/mid"]' ]
}

@test "widen validation for shared changes, empty ranges and intermediate graph changes" {
    [ "$(bash "$ci/affected.sh" HEAD)" = "$all" ]
    touch shared
    git add .
    git commit -qm shared
    [ "$(bash "$ci/affected.sh" HEAD^)" = "$all" ]
    echo '{"name":"mid"}' >packages/mid/package.json
    git commit -qam detach
    git revert --no-edit HEAD
    touch packages/lib/change
    git add .
    git commit -qm change
    [ "$(bash "$ci/affected.sh" HEAD~3)" = "$all" ]
}

@test "build prerequisites first and propagate test failures" {
    export PACKAGES='[".","packages/app"]'
    bash "$ci/packages.sh" build
    [ -f packages/app/built ]
    run bash "$ci/packages.sh" test
    [ "$status" -ne 0 ]
}

@test "reject empty or unsafe selectors and missing versioned builds" {
    for selection in '[]' '["../outside"]' '["*"]' '["missing"]'; do
        PACKAGES="$selection" run bash "$ci/packages.sh" build
        [ "$status" -ne 0 ]
    done
    export PACKAGES='["."]'
    bash "$ci/packages.sh" build
    BUILD_VERSION=1.0.0 run bash "$ci/packages.sh" build
    [ "$status" -ne 0 ]
}

@test "archive only verified, nonempty versioned output" {
    export BUILD_VERSION=1.0.0-rc.1 GITHUB_RUN_ID=42 GITHUB_RUN_ATTEMPT=2
    mkdir dist
    echo "$BUILD_VERSION" >dist/version
    run bash "$ci/archive.sh"
    [ "$status" -ne 0 ]
    cat >package.json <<'JSON'
{"name":"root","scripts":{"verify:build":"grep -Fx \"$BUILD_VERSION\" dist/version"}}
JSON
    bash "$ci/archive.sh"
    [ "$(tar -xOzf dist-42-2.tar.gz ./version)" = "$BUILD_VERSION" ]
    echo stale >dist/version
    run bash "$ci/archive.sh"
    [ "$status" -ne 0 ]
}
