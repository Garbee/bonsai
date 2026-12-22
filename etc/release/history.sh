#!/usr/bin/env bash
set -euo pipefail

head=$(git rev-parse --verify HEAD)

# Stable tags can live on a stabilization branch outside HEAD's ancestry.
number='(0|[1-9][0-9]*)'
stable="^v$number\\.$number\\.$number$"
tags=$(git tag --list 'v*' --sort=-version:refname)
latest=
base=
previous=
picks=()
fail() {
    echo "Invalid release history at $tag: $1" >&2
    exit 1
}
while IFS= read -r tag; do
    [[ $tag =~ $stable ]] || continue
    ref="refs/tags/$tag"
    [[ $(git cat-file -t "$ref") == tag ]] || fail "expected an annotated tag"
    if [[ -n $latest && $previous != "$tag" ]]; then
        fail "expected Previous-Release to link to $tag"
    fi

    metadata=$(git for-each-ref --format='%(contents)' "$ref")
    previous=
    origin=
    while IFS= read -r line; do
        case $line in
        Release-Base:*)
            [[ -z $origin ]] || fail "duplicate Release-Base"
            origin=${line#Release-Base: }
            ;;
        Previous-Release:*)
            [[ -z $previous ]] || fail "duplicate Previous-Release"
            previous=${line#Previous-Release: }
            [[ $previous =~ $stable ]] || fail "malformed Previous-Release"
            ;;
        Cherry-Picked:*)
            read -r _ original pick extra <<<"$line"
            [[ -z $extra && $original =~ ^[a-f0-9]+$ && $pick =~ ^[a-f0-9]+$ &&
                ${#original} -eq ${#head} && ${#pick} -eq ${#head} ]] || fail "malformed Cherry-Picked"
            git merge-base --is-ancestor "$original" "$head" || fail "original is outside main"
            git merge-base --is-ancestor "$pick" "$ref" || fail "pick is outside release"
            picks+=("$original")
            ;;
        esac
    done <<<"$metadata"
    [[ $origin =~ ^[a-f0-9]+$ && ${#origin} -eq ${#head} ]] || fail "expected a full Release-Base"
    git merge-base --is-ancestor "$origin" "$ref" || fail "base is outside release"
    git merge-base --is-ancestor "$origin" "${base:-$head}" || fail "base is outside history"
    if [[ -z $latest ]]; then
        latest=$tag
        base=$origin
    fi
done <<<"$tags"
[[ -z $previous ]] || fail "missing previous tag $previous"
jq -cn --arg tag "$latest" --arg base "$base" \
    '{previous:$tag,base:$base,picks:$ARGS.positional}' --args "${picks[@]}"
