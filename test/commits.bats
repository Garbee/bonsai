#!/usr/bin/env bats

setup() {
    cd "$BATS_TEST_TMPDIR" || return 1
    git init -q -b main
    git config user.name Tester
    git config user.email test@example.org
    cp -R "$BATS_TEST_DIRNAME/../etc" .
}

@test "internal commits and editor comments need no release metadata" {
    printf 'doc: update guides\n\n# Version-Bump: Major\n' >message
    bash etc/git/commit-msg.sh message
}

@test "accept all bumps, multiple notes and standard trailers in any order" {
    for bump in Major Minor Patch; do
        printf 'doc: update guides\n\nChangelog: First\nSigned-off-by: A <a@example.org>\nVersion-Bump: %s\nChangelog: Second\n' "$bump" |
            bash etc/git/commit-msg.sh --stdin
    done
}

@test "reject malformed, misplaced, scoped and unpaired trailers" {
    for fields in 'Version-Bump: Patch' 'Changelog: Note' \
        'Version-Bump: minor\nChangelog: Note' \
        'Version-bump: Patch\nchangelog: Note' \
        'Version-Bump: Patch\nChangelog:  ' \
        'Version-Bump: Major\nVersion-Bump: Minor\nChangelog: Note' \
        'Version-Bump: Patch\nChangelog: One\n  Two' \
        'Version-Bump: [app] Patch\nChangelog: [app] Note' \
        'Version-Bump: Patch\nChangelog: Note\n\nMore text'; do
        printf 'doc: update guides\n\n%b\n' "$fields" >message
        run bash etc/git/commit-msg.sh message
        [ "$status" -eq 1 ] || {
            echo "Accepted $fields"; return 1
        }
    done
}

@test "reject malformed and multiple revert lines" {
    printf 'doc: undo change\n\nThis reverts commit abc.\n' >message
    run bash etc/git/commit-msg.sh message
    [ "$status" -eq 1 ]
    printf 'doc: undo change\n\nThis reverts commit %040d.\nThis reverts commit %040d.\n' 1 2 >message
    run bash etc/git/commit-msg.sh message
    [ "$status" -eq 1 ]
}

@test "check every commit even when the tip has valid metadata" {
    git commit -qm base --allow-empty
    git commit -qm 'doc: break metadata' -m 'Version-Bump: Minor' --allow-empty
    git commit -qm 'doc: update guides' --allow-empty
    run bash etc/ci/commits.sh HEAD~2 HEAD
    [ "$status" -eq 1 ]
    [[ "$output" == *"pair Version-Bump"* ]]
}

@test "reject a revert targeting a commit outside the branch" {
    git commit -qm base --allow-empty
    git switch -qc other
    git commit -qm unrelated --allow-empty
    target=$(git rev-parse HEAD)
    git switch -q main
    git commit -qm 'doc: undo change' -m "This reverts commit $target." --allow-empty
    run bash etc/ci/commits.sh HEAD~1 HEAD
    [ "$status" -eq 1 ]
    [[ "$output" == *"must precede"* ]]
}

@test "accept a native revert but reject additional edits" {
    git commit -qm base --allow-empty
    echo change >file
    git add file
    git commit -qm 'doc: add file'
    git revert --no-edit HEAD
    bash etc/ci/commits.sh HEAD~2 HEAD
    echo unrelated >extra
    git add extra
    git commit -q --amend --no-edit
    run bash etc/ci/commits.sh HEAD~2 HEAD
    [ "$status" -eq 1 ]
    [[ "$output" == *"pure revert"* ]]
}

@test "a root commit can be reverted to the empty tree" {
    echo initial >file
    git add file
    git commit -qm initial
    git revert --no-edit HEAD
    bash etc/ci/commits.sh HEAD~1 HEAD
}

@test "require an area, summary and blank line before the body" {
    for message in 'Update docs' 'doc: ' 'doc: update guides.' 'doc: update guides\nBody'; do
        printf '%b\n' "$message" >message
        run bash etc/git/commit-msg.sh message
        [ "$status" -eq 1 ]
    done
}

@test "limit subject and body lines to 60 characters but allow long trailers" {
    subject=$(printf 'git: hooks: check %042d' 1)
    body=$(printf '%060d' 1)
    printf '%s\n\n%s\n\nVersion-Bump: Patch\nChangelog: %s\n' "$subject" "$body" "$body" >message
    bash etc/git/commit-msg.sh message
    printf '%sx\n' "$subject" >message
    run bash etc/git/commit-msg.sh message
    [ "$status" -eq 1 ]
    printf '%s\n\n%sx\n\nSigned-off-by: Tester <test@example.org>\n' "$subject" "$body" >message
    run bash etc/git/commit-msg.sh message
    [ "$status" -eq 1 ]
}
