#!/usr/bin/env bash
set -euo pipefail

jq '[{version:("v"+.version),extra:{notes:.notes},commits:[],submodule_commits:{}} +
    (["github","gitlab","gitea","bitbucket","azure_devops"] | map({key:.,value:{contributors:[]}}) | from_entries)]' |
    git-cliff --config etc/release/cliff.toml --from-context -
