#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_TOKEN:?Set REPOSITORY_ADMIN_TOKEN on the repository-admin environment}"
: "${GITHUB_REPOSITORY:?}" "${GITHUB_SHA:?}"
case "${OPERATION:?}" in
plan | apply) ;;
*) exit 2 ;;
esac

export TF_VAR_repository="$GITHUB_REPOSITORY"
rulesets=$(gh api --paginate --slurp "repos/$GITHUB_REPOSITORY/rulesets?includes_parents=false&per_page=100" |
    jq -ce 'if length > 0 and all(.[]; type == "array") then
        [.[][] | {name, id}] else error("Invalid ruleset response") end')
export TF_VAR_rulesets="$rulesets"

enable_immutability=false
if [[ ${ENFORCE_IMMUTABLE_RELEASES:-false} == true ]]; then
    # GitHub returns 404 when release immutability is disabled.
    releases="repos/$GITHUB_REPOSITORY/immutable-releases"
    if response=$(gh api --include --silent "$releases" 2>&1); then
        echo "Immutable releases are already enabled."
    elif [[ $response =~ ^HTTP/[^[:space:]]+[[:space:]]404[[:space:]] ]]; then
        enable_immutability=true
        echo "GitHub API plan: enable immutable releases."
    else
        echo "Could not check release immutability." >&2
        exit 1
    fi
fi

# shellcheck disable=SC2016 # GitHub resolves the GraphQL variables.
repository=$(gh api graphql -f owner="${GITHUB_REPOSITORY%/*}" -f name="${GITHUB_REPOSITORY#*/}" \
    -f query='query($owner:String!, $name:String!) {
        repository(owner:$owner, name:$name) {
            id hasSponsorshipsEnabled hasPullRequestsEnabled pullRequestCreationPolicy
        }
    }' | jq -ce '.data.repository | select(
        (.id | type) == "string" and (.hasSponsorshipsEnabled | type) == "boolean" and
        (.hasPullRequestsEnabled | type) == "boolean" and
        (.hasPullRequestsEnabled == false or .pullRequestCreationPolicy == "ALL" or
         .pullRequestCreationPolicy == "COLLABORATORS_ONLY")
    )')
update_features=false
if jq -e '.hasSponsorshipsEnabled' <<<"$repository" >/dev/null; then
    update_features=true
    echo "GitHub API plan: disable sponsorships."
else
    echo "Sponsorships are already disabled."
fi
if jq -e '.hasPullRequestsEnabled and .pullRequestCreationPolicy == "COLLABORATORS_ONLY"' <<<"$repository" >/dev/null; then
    echo "Pull requests are already limited to collaborators."
else
    update_features=true
    echo "GitHub API plan: enable pull requests for collaborators only."
fi

cd infra/github
tofu plan -input=false -out=tfplan
if [[ $OPERATION == apply ]]; then
    head=$(gh api "repos/$GITHUB_REPOSITORY/commits/main" --jq .sha)
    if [[ $head != "$GITHUB_SHA" ]]; then
        echo "main has moved. Dispatch a new run." >&2
        exit 1
    fi
    tofu apply -input=false tfplan
    if [[ $enable_immutability == true ]]; then
        gh api --method PUT "$releases"
    fi
    if [[ $update_features == true ]]; then
        # shellcheck disable=SC2016 # GitHub resolves the GraphQL variable.
        gh api graphql -f id="$(jq -r '.id' <<<"$repository")" \
            -f query='mutation($id:ID!) {
                updateRepository(input:{
                    repositoryId:$id, hasSponsorshipsEnabled:false,
                    hasPullRequestsEnabled:true, pullRequestCreationPolicy:COLLABORATORS_ONLY
                }) {
                    repository { hasSponsorshipsEnabled hasPullRequestsEnabled pullRequestCreationPolicy }
                }
            }' | jq -e '.data.updateRepository.repository |
                .hasSponsorshipsEnabled == false and .hasPullRequestsEnabled == true and
                .pullRequestCreationPolicy == "COLLABORATORS_ONLY"' >/dev/null
    fi
fi
