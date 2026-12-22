---
number: 3
title: 'Use serde_json'
status: proposed
date: 2026-12-22
package: "serde_json"
source: "cargo"
source_url: "pkg:cargo/serde_json@1.0.157"
version: "1.0.157"
scope: "server runtime"
license: "MIT OR Apache-2.0"
license_review: pending
owner: "Bonsai maintainers"
---

# Use serde_json

## Context and Problem Statement

The [HTTP server] needs to parse public tree submissions before opening
the database. It also returns a JSON configuration object. The existing
[rusqlite] dependency found by `pnpm ddr list` can construct JSON during
SQL queries, but using it for input validation would require a connection
even for invalid input.

## Considered Options

* `serde_json` parses bounded bodies and preserves the distinction between
  missing fields, nulls, numbers and strings.
* A custom parser would need tests and maintenance for JSON escaping,
  Unicode and number syntax.
* Axum's JSON extractor also uses `serde_json`. Reading the request directly
  keeps the opt-in check ahead of body processing and preserves the API's
  content type and error handling.

## License Review

The [HTTP dependency inventory][inventory] covers this version and every
transitive dependency in [Cargo.lock]. Use the MIT option where available.
Keep the notices with redistributed components. The parser runs on the
server. Maintainer review is pending.

## Security and Maintenance

pnpm verifies the locked sources by checksum. The parser accepts at most
1,024 UTF-16 code units and reads at most 3,072 UTF-8 bytes. Track parser
fixes and retest input boundaries when upgrading.

## Decision Outcome

Propose `serde_json` for the HTTP boundary. Keep SQLite's existing JSON
output for tree queries.

### Confirmation

On macOS arm64 with Rust 1.100.1, `pnpm test` passed the [HTTP tests].
Malformed JSON, invalid limits and oversized submissions returned 400
without creating a database. A Unicode title round-tripped through the CLI.

### Reassessment and Removal

Review dependency, license and distribution changes. Revisit the parser
and configuration response if the public API changes formats.

[Cargo.lock]: ../../Cargo.lock
[HTTP server]: ../../crates/server/src/http.rs
[HTTP tests]: ../../test/server.test.js
[inventory]: 0002-use-axum.md#license-review
[rusqlite]: 0001-use-rusqlite.md
