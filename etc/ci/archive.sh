#!/usr/bin/env bash
set -euo pipefail

# The project knows how to read its embedded version. Require its verifier
# to compare the built output against BUILD_VERSION before packaging.
: "${BUILD_VERSION:?expected release version}"
pnpm run verify:build
[[ -d dist && ! -L dist && -n $(find dist -type f -print -quit) ]] || {
    echo 'Expected files under dist/' >&2
    exit 1
}
archive="dist-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}.tar.gz"
tar -czf "$archive" -C dist .
tar -tzf "$archive" >/dev/null
