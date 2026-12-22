#!/usr/bin/env bash
set -euo pipefail
shopt -s inherit_errexit

graduate=false
json=false
github=false
for option in "$@"; do
    case $option in
    --graduate) graduate=true ;;
    --github)
        github=true
        graduate=${GRADUATE:-false}
        ;;
    --json) json=true ;;
    *)
        echo "Unknown option: $option" >&2; exit 1
        ;;
    esac
done

if [[ $(git rev-parse --is-shallow-repository) == true ]]; then
    echo "Release planning needs complete history and release tags" >&2
    exit 1
fi
if ! head=$(git rev-parse --verify --quiet HEAD); then
    echo "Release preview needs a commit. This checkout has no HEAD yet." >&2
    exit 1
fi
history=$(bash etc/release/history.sh)
base=$(jq -r .base <<<"$history")
commits=$(git rev-list --reverse --topo-order "${base:+$base..}$head")

plan=$(bash etc/release/plan.sh "$graduate" <<<"$commits")
version=$(jq -r '.version // empty' <<<"$plan")
candidate=
if [[ -n $version ]]; then
    tags=$(git tag --list "v$version-rc.*")
    counter=$(jq -Rn '[inputs | split("-rc.")[1] // "" | select(test("^[1-9][0-9]*$")) | tonumber] | (max // 0)+1' <<<"$tags")
    candidate="v$version-rc.$counter"
fi
if $github; then
    printf 'version=%s\ncandidate=%s\n' "$version" "$candidate" >>"${GITHUB_OUTPUT:?}"
fi
if $json; then
    jq --arg candidate "$candidate" '.candidate = (if $candidate == "" then null else $candidate end)' <<<"$plan"
    exit 0
fi

printf '# Release preview\n\nCommit **%s**  \nPrevious stable **%s**\n\n' "$head" "$(jq -r '.previous | if .=="" then "none" else . end' <<<"$history")"
jq -r '.review[] | "- Review \(.id) — \(.reason)"' <<<"$plan"
if [[ -z $version ]]; then
    echo 'No release proposed. No active version bumps remain.'
    exit 0
fi
printf 'Next candidate **%s**\n\n' "$candidate"
bash etc/release/notes.sh <<<"$plan"
