#!/usr/bin/env bats

setup() {
    export GITHUB_TOKEN=fake GITHUB_REPOSITORY=example/template GITHUB_SHA=abc OPERATION=plan
    export PATH="$BATS_TEST_TMPDIR:$PATH"
    mkdir -p "$BATS_TEST_TMPDIR/infra/github"
    cd "$BATS_TEST_TMPDIR" || return
    cat >gh <<'SH'
#!/usr/bin/env bash
case "$*" in
    "api graphql -f owner=example -f name=template -f query=query("*)
        printf '{"data":{"repository":{"id":"R_test","hasSponsorshipsEnabled":%s,"hasPullRequestsEnabled":%s,"pullRequestCreationPolicy":"%s"}}}\n' \
            "${SPONSORS:-false}" "${PRS:-true}" "${POLICY:-COLLABORATORS_ONLY}" ;;
    "api graphql -f id=R_test -f query=mutation("*"hasSponsorshipsEnabled:false"*"hasPullRequestsEnabled:true"*"pullRequestCreationPolicy:COLLABORATORS_ONLY"*)
        touch "$BATS_TEST_TMPDIR/features_updated"
        printf '{"data":{"updateRepository":{"repository":{"hasSponsorshipsEnabled":false,"hasPullRequestsEnabled":true,"pullRequestCreationPolicy":"%s"}}}}\n' \
            "${RESULT_POLICY:-COLLABORATORS_ONLY}" ;;
    "api --paginate --slurp repos/example/template/rulesets?includes_parents=false&per_page=100")
        echo "${PAGES:-[[]]}"
        exit "${LOOKUP_STATUS:-0}" ;;
    "api repos/example/template/commits/main --jq .sha") echo "${HEAD_SHA:-abc}" ;;
    "api --include --silent repos/example/template/immutable-releases")
        touch "$BATS_TEST_TMPDIR/checked_releases"
        echo "HTTP/2.0 ${RELEASE_STATUS:-200} response"
        [[ ${RELEASE_STATUS:-200} == 200 ]] ;;
    "api --method PUT repos/example/template/immutable-releases")
        touch "$BATS_TEST_TMPDIR/enabled" ;;
    *) exit 2 ;;
esac
SH
    cat >tofu <<'SH'
#!/usr/bin/env bash
echo "$TF_VAR_repository $TF_VAR_rulesets $*" >> "$BATS_TEST_TMPDIR/calls"
exit "${PLAN_STATUS:-0}"
SH
    chmod +x gh tofu
}

@test "plan passes all pages of identities without applying" {
    export PAGES='[[{"name":"other","id":1}],[{"name":"repository-admin-main","id":2,"enforcement":"disabled"}]]'
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [ "$(cat calls)" = 'example/template [{"name":"other","id":1},{"name":"repository-admin-main","id":2}] plan -input=false -out=tfplan' ]
}

@test "an empty inventory still plans and applies the saved plan" {
    export OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [ ! -e enabled ]
    [ ! -e features_updated ]
    [ "$(cat calls)" = 'example/template [] plan -input=false -out=tfplan
example/template [] apply -input=false tfplan' ]
}

@test "enabled sponsorships are previewed and disabled only on apply" {
    export SPONSORS=true
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [[ $output == *"disable sponsorships"* ]]
    [ ! -e features_updated ]
    export OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [ -e features_updated ]
}

@test "an unreadable sponsorship setting blocks apply" {
    export SPONSORS=null OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -ne 0 ]
    [ ! -e calls ]
}

@test "unmanaged release immutability skips the API during plan and apply" {
    unset ENFORCE_IMMUTABLE_RELEASES
    for operation in plan apply; do
        run env OPERATION="$operation" bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
        [ "$status" -eq 0 ]
        run env OPERATION="$operation" ENFORCE_IMMUTABLE_RELEASES=false RELEASE_STATUS=404 bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
        [ "$status" -eq 0 ]
        [ ! -e checked_releases ]
        [ ! -e enabled ]
    done
}

@test "enforcement leaves existing immutable releases enabled without writing" {
    export ENFORCE_IMMUTABLE_RELEASES=true OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [ -e checked_releases ]
    [ ! -e enabled ]
}

@test "disabled immutable releases are previewed and enabled only on apply" {
    export ENFORCE_IMMUTABLE_RELEASES=true RELEASE_STATUS=404
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [[ $output == *"enable immutable releases"* ]]
    [ ! -e enabled ]
    export OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [ -e enabled ]
}

@test "an API permission error blocks changes to release settings" {
    export ENFORCE_IMMUTABLE_RELEASES=true OPERATION=apply RELEASE_STATUS=403
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -ne 0 ]
    [ ! -e calls ]
    [ ! -e enabled ]
}

@test "a partial API failure cannot become an empty inventory" {
    export OPERATION=apply LOOKUP_STATUS=1
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -ne 0 ]
    [ ! -e calls ]
}

@test "a moved main branch blocks apply" {
    export OPERATION=apply HEAD_SHA=def
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -ne 0 ]
    [ "$(wc -l <calls)" -eq 1 ]
}

@test "a failed plan blocks apply" {
    export OPERATION=apply PLAN_STATUS=1
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -ne 0 ]
    [ "$(wc -l <calls)" -eq 1 ]
}

@test "open pull requests are restricted to collaborators only on apply" {
    export POLICY=ALL
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [[ $output == *"collaborators only"* ]]
    [ ! -e features_updated ]
    export OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [ -e features_updated ]
}

@test "disabled pull requests are enabled with the collaborator restriction" {
    export PRS=false OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -eq 0 ]
    [ -e features_updated ]
}

@test "an unknown pull request policy stops apply before any changes" {
    export POLICY=UNKNOWN OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -ne 0 ]
    [ ! -e calls ]
    [ ! -e features_updated ]
}

@test "apply fails if GitHub still allows pull requests from everyone" {
    export POLICY=ALL RESULT_POLICY=ALL OPERATION=apply
    run bash "$BATS_TEST_DIRNAME/../etc/ci/repository.sh"
    [ "$status" -ne 0 ]
    [ -e features_updated ]
}
