#!/usr/bin/env bash
set -euo pipefail
shopt -s inherit_errexit

fail() {
    echo "$*" >&2; exit 1
}
skip() {
    echo "$*"; exit 0
}
op=${OPERATION:?}
expected=${CANDIDATE:-}
main=$(git rev-parse HEAD)
dir=${RUNNER_TEMP:?}/train
mkdir "$dir"
export GIT_COMMITTER_NAME='Release automation'
export GIT_COMMITTER_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
history=$(bash etc/release/history.sh)
previous=$(jq -r .previous <<<"$history")
baseline=$(jq -r .base <<<"$history")
base=$main
kind=regular
old=
rc=
tag=
tip=$main
version=
build=false
picks=()
requested=()
read -ra requested <<<"${COMMITS:-}"
[[ ${COMMITS:-} != *$'\n'* ]] || fail "Expected one line of IDs"

save() {
    jq -n --arg action "$1" --arg branch "release/$version" --arg old "$old" \
        --arg tip "$tip" --arg tag "$tag" --arg candidate "$rc" --arg main "$main" \
        '{action:$action,branch:$branch,old:$old,tip:$tip,tag:$tag,candidate:$candidate,main:$main}' >"$dir/state"
    printf 'ready=true\nbuild=%s\n' "$build" >>"${GITHUB_OUTPUT:?}"
    echo "$1 release/$version $tag at $tip"
    exit 0
}

branches=$(git for-each-ref --format='%(refname:strip=3)' refs/remotes/origin/release/)
if [[ $op == promote || $op == abandon || $op == cleanup ]]; then
    [[ -n $expected ]] || fail "Candidate required"
fi
if [[ -n $branches ]]; then
    [[ $branches =~ ^release/([0-9]+\.[0-9]+\.[0-9]+)$ ]] || fail "Expected one default release branch"
    version=${BASH_REMATCH[1]}
    old=$(git rev-parse "refs/remotes/origin/$branches")
    tip=$old
    tags=$(git tag -l "v$version-rc.*" --sort=-version:refname)
    rc=${tags%%$'\n'*}
    [[ $rc =~ ^v[0-9]+\.[0-9]+\.[0-9]+-rc\.[1-9][0-9]*$ ]] || fail "Missing candidate"
    [[ $(git rev-parse "$rc^{commit}") == "$tip" ]] || fail "Release tip differs from latest candidate"
    [[ -z $expected || $expected == "$rc" ]] || fail "Stale candidate, expected $rc"
    [[ $(git cat-file -t "refs/tags/$rc") == tag ]] || fail "Expected annotated candidate"
    git for-each-ref --format='%(contents)' "refs/tags/$rc" >"$dir/metadata"
    base=$(sed -n 's/^Release-Base: //p' "$dir/metadata")
    kind=$(sed -n 's/^Train: //p' "$dir/metadata")
    [[ $base =~ ^[0-9a-f]{40}$ && $kind =~ ^(regular|graduate|hotfix)$ ]] || fail "Unknown train metadata"
    git merge-base --is-ancestor "$base" "$main"
    git merge-base --is-ancestor "$base" "$tip"
    mapfile -t picks < <(awk '/^Cherry-Picked: / {print $2}' "$dir/metadata")
    if git show-ref --verify --quiet "refs/tags/v$version"; then
        [[ $(git rev-parse "v$version^{commit}") == "$tip" ]] || fail "Stable tag mismatch"
        git for-each-ref --format='%(contents)' "refs/tags/v$version" |
            grep -Fx "Approved-Candidate: $rc" >/dev/null || fail "Stable tag belongs to a different train"
        tag=v$version
        case $op in
        cleanup | evaluate) save cleanup ;;
        promote) save resume ;;
        *) fail "Train frozen after stable tagging" ;;
        esac
    fi
    [[ $(sed -n 's/^Previous-Release: //p' "$dir/metadata") == "$previous" ]] || fail "Stable baseline changed"
    case $op in
    abandon)
        save abandon
        ;;
    promote) ;;
    evaluate | stabilize) ;;
    *) fail "Finish the current train first" ;;
    esac
else
    case $op in
    cleanup) skip "Release branch already absent" ;;
    stabilize)
        [[ -z $expected && -z ${COMMITS:-} ]] && skip "No active train"
        fail "No active train"
        ;;
    graduate) kind=graduate ;;
    hotfix)
        [[ -n $previous && ${#requested[@]} -gt 0 ]] || fail "Hotfix requires a stable release and commits"
        kind=hotfix
        base=$baseline
        tip=$(git rev-parse "$previous^{commit}")
        ;;
    evaluate) ;;
    *) fail "No active train" ;;
    esac
fi

selected=()
if [[ $kind != hotfix ]]; then
    range=$(git rev-list --reverse --topo-order "${baseline:+$baseline..}$base")
    if [[ -n $range ]]; then
        mapfile -t selected <<<"$range"
    fi
fi
selected+=("${picks[@]}")
contains() { [[ " ${selected[*]} " == *" $1 "* ]]; }
shipped() {
    [[ -n $baseline ]] && git merge-base --is-ancestor "$1" "$baseline" && return 0
    jq -e --arg id "$1" '.picks | index($id) != null' <<<"$history" >/dev/null
}

# Scan the entire deferred range so a missed push can be reconciled later.
pending=()
if [[ -n $old ]]; then
    deferred=$(git rev-list --reverse "$base..$main" --grep='^This reverts commit ')
    for id in $deferred; do
        contains "$id" && continue
        target=$(bash etc/git/validate.sh "$id" --json | jq -r .revert)
        if [[ -n $target ]] && contains "$target" && ! shipped "$target"; then
            pending+=("$id")
        fi
    done
fi
if [[ $op == promote ]]; then
    (("${#pending[@]}" == 0)) || fail "Apply pending reverts before promotion"
    tag=v$version
    build=true
    save promote
fi

if (("${#requested[@]}" > 0)); then
    [[ $op == hotfix || ($op == stabilize && -n $expected) ]] || fail "Specify an active candidate for fixes"
fi
for id in "${requested[@]}"; do
    if [[ ! $id =~ ^[a-f0-9]{40}$ ]] || ! git merge-base --is-ancestor "$id" "$main"; then fail "Expected full main commit ID"; fi
    if contains "$id" || shipped "$id"; then fail "Change already included"; fi
    entry=$(bash etc/git/validate.sh "$id" --json)
    jq -e '.bump == "" or .bump == "Patch"' <<<"$entry" >/dev/null || fail "Incompatible fix"
    target=$(jq -r .revert <<<"$entry")
    if [[ -n $target ]] && ! shipped "$target"; then fail "Unreleased reverts are applied automatically"; fi
    pending+=("$id")
done
if [[ -n $old && ${#pending[@]} == 0 ]]; then
    tag=$rc
    save resume
fi

git worktree add --quiet --detach "$dir/tree" "$tip"
for id in "${pending[@]}"; do
    git -C "$dir/tree" cherry-pick "$id" || fail "Conflict on $id, release branch unchanged"
    tip=$(git -C "$dir/tree" rev-parse HEAD)
    selected+=("$id")
    printf 'Cherry-Picked: %s %s\n' "$id" "$tip" >>"$dir/new-picks"
done
graduate=false
if [[ $kind == graduate ]]; then graduate=true; fi
plan=$(printf '%s\n' "${selected[@]}" | bash etc/release/plan.sh "$graduate")
target=$(jq -r '.version // empty' <<<"$plan")
if [[ -z $target ]]; then
    if [[ -n $old ]]; then
        # Only the previous candidate was pushed. The revert is local.
        tip=$old
        save abandon
    fi
    skip "No release due"
fi
if [[ $kind == hotfix ]]; then
    jq -e '.bump == "Patch"' <<<"$plan" >/dev/null || fail "A hotfix requires a Patch"
fi
version=${version:-$target}
tags=$(git tag -l "v$version-rc.*" --sort=-version:refname)
last=${tags%%$'\n'*}
counter=${last##*.}
[[ -z $counter || $counter =~ ^[1-9][0-9]*$ ]] || fail "Invalid candidate counter"
tag=v$version-rc.$((${counter:-0} + 1))
{
    echo "Release-Base: $base"
    if [[ -n $previous ]]; then echo "Previous-Release: $previous"; fi
    echo "Train: $kind"
    if [[ -n $old ]]; then sed -n '/^Cherry-Picked: /p' "$dir/metadata"; fi
    if [[ -f $dir/new-picks ]]; then cat "$dir/new-picks"; fi
    jq -cr '"Release-Notes: " + (.notes | tojson)' <<<"$plan"
} >"$dir/next"
mv "$dir/next" "$dir/metadata"
build=true
save candidate
