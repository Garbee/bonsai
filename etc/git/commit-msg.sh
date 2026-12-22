#!/usr/bin/env bash
set -euo pipefail

# The local hook sees editor comments and possibly a verbose diff. CI sees
# the stored message and must not strip lines that were actually committed.
case ${1-} in
--stdin) message=$(cat) ;;
*) message=$(sed '/^# ------------------------ >8 ------------------------$/,$d' "${1:?expected commit message file}" | git stripspace --strip-comments) ;;
esac

fail() {
    printf 'Invalid commit message: %s (see .agents/skills/commit/SKILL.md and doc/commit-trailers.md)\n' "$1" >&2
    exit 1
}

subject=${message%%$'\n'*}
((${#subject} <= 60)) || fail "subject exceeds 60 characters"
[[ $subject != *. ]] || fail "omit the trailing period from the subject"
if [[ $message != "$subject" && $message != "$subject"$'\n\n'* ]]; then
    fail "separate the subject from the body with a blank line"
fi

trailers=$(git interpret-trailers --parse <<<"$message")
# Exempt only the final trailer paragraph from body wrapping.
body=$message
if [[ -n $trailers ]]; then
    body=${message%$'\n\n'*}
fi
while IFS= read -r line; do
    [[ $line == "This reverts commit "* ]] && continue
    ((${#line} <= 60)) || fail "body line exceeds 60 characters"
done <<<"$body"

# Count raw fields too. Git otherwise silently ignores misplaced trailers
# and unfolds continuation lines, hiding errors in release notes.
fields=0
previous=false
revert=
while IFS= read -r line; do
    if [[ $line =~ ^This\ reverts\ commit([[:space:]]|$) ]]; then
        [[ -z $revert ]] || fail "only one revert is allowed"
        [[ $line =~ ^This\ reverts\ commit\ ([0-9a-f]{40}|[0-9a-f]{64})\.$ ]] ||
            fail "use the full Git revert reference"
        revert=${BASH_REMATCH[1]}
    fi
    if $previous && [[ $line =~ ^[[:space:]]+[^[:space:]] ]]; then
        fail "release trailers must occupy one line each"
    fi
    previous=false
    shopt -s nocasematch
    if [[ $line =~ ^[[:space:]]*(version-bump|changelog)[[:space:]]*[:=] ]]; then
        shopt -u nocasematch
        [[ $line =~ ^(Version-Bump|Changelog): ]] || fail "use Version-Bump: or Changelog: exactly"
        fields=$((fields + 1))
        previous=true
    else
        shopt -u nocasematch
    fi
done <<<"$message"

# Git generates a special subject for native reverts.
if [[ -z $revert || $subject != 'Revert "'*'"' ]]; then
    [[ $subject =~ ^[[:alnum:]_./-]+:\ [^[:space:]] ]] ||
        fail "expected area: summary"
fi

bump=
notes=0
while IFS= read -r line; do
    case $line in
    Version-Bump:*)
        [[ -z $bump ]] || fail "duplicate Version-Bump"
        bump=${line#Version-Bump: }
        [[ $bump =~ ^(Major|Minor|Patch)$ ]] || fail "expected Major, Minor or Patch for the default unit"
        ;;
    Changelog:*)
        [[ $line =~ ^Changelog:\ [^[:space:]] ]] || fail "empty Changelog"
        [[ $line != 'Changelog: ['* ]] || fail "the default unit has no scope"
        notes=$((notes + 1))
        ;;
    *) continue ;;
    esac
    fields=$((fields - 1))
done <<<"$trailers"

((fields == 0)) || fail "put trailers in a final paragraph after a blank line"
if [[ -n $bump && $notes == 0 || -z $bump && $notes != 0 ]]; then
    fail "pair Version-Bump with at least one Changelog"
fi

# Only history validation consumes the target.
if [[ ${1-} == --stdin ]]; then
    printf '%s' "$revert"
fi
