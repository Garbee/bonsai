---
number: 1
title: 'Use rusqlite'
status: proposed
date: 2026-12-22
package: "rusqlite"
source: "cargo"
source_url: "pkg:cargo/rusqlite@0.44.0"
version: "0.44.0"
scope: "server runtime"
license: "MIT"
license_review: pending
owner: "Bonsai maintainers"
---

# Use rusqlite

## Context and Problem Statement

The [server] needs to create a SQLite file and preserve feedback across
restarts. `pnpm ddr list` returned no prior database decisions.

## Considered Options

* `rusqlite` exposes SQLite connections and parameter binding in Rust.
  Its `bundled` feature pins the engine across development and deployment.
* Calling SQLite's C API directly would put the server in charge of pointer
  lifetimes, statement cleanup and error conversion.
* SQLx supports SQLite and asynchronous queries. Its runtime and support
  for other databases add little value to synchronous startup.

## License Review

The inventory below covers the [locked crates][lock] and the C source built
by `libsqlite3-sys`. After `pnpm install --frozen-lockfile`, reproduce the
tree with `pnpm exec cargo tree --frozen --target all`. The package manifests
and license files are under `.pnpm/crates/crates-io/<name>-<version>/`.

| Component | Parent | Use | Declared license |
| --- | --- | --- | --- |
| rusqlite 0.44.0 | server | Runtime | MIT |
| bitflags 2.13.2 | rusqlite | Runtime | MIT OR Apache-2.0 |
| fallible-iterator 0.3.0 | rusqlite | Runtime | MIT OR Apache-2.0 |
| fallible-streaming-iterator 0.1.9 | rusqlite | Runtime | MIT OR Apache-2.0 |
| smallvec 1.16.7 | rusqlite | Runtime | MIT OR Apache-2.0 |
| libsqlite3-sys 0.41.0 | rusqlite | Runtime | MIT |
| SQLite 3.55.0 | libsqlite3-sys | Bundled runtime | Public domain dedication in `sqlite3/sqlite3.c` |
| cc 1.15.0 | libsqlite3-sys | Build | MIT OR Apache-2.0 |
| pkg-config 0.3.34 | libsqlite3-sys | Build | MIT OR Apache-2.0 |
| vcpkg 0.2.15 | libsqlite3-sys | Build | MIT OR Apache-2.0 |
| find-msvc-tools 0.1.18 | cc | Build | MIT OR Apache-2.0 |
| shlex 2.0.1 | cc | Build | MIT OR Apache-2.0 |

The proposed license choice is MIT wherever a choice exists. The inventory
was checked against `Cargo.toml`, `LICENSE` and `LICENSE-MIT` in the installed
sources on 2026-12-22. Keep copyright and permission notices with any
redistributed components. The server runs on the host. No code from these
packages goes to browsers. Maintainer review is pending.

## Security and Maintenance

pnpm vendors the sources using the checksums in [Cargo.lock][lock].
The server needs write access to the file and its parent directory for
SQLite journals. Database setup needs no network access or credentials.
Track SQLite fixes alongside updates to the Rust bindings.

## Decision Outcome

Propose `rusqlite` with only the `bundled` feature enabled. This keeps the
server independent of the host SQLite version. Builds require a C compiler
and SQLite updates require rebuilding the binary.

### Confirmation

On macOS arm64 with Rust 1.100.1, `pnpm test` passed both [startup tests][tests].
A message survived a second run against the same file, and startup with
`:memory:` failed as expected.

### Reassessment and Removal

Review changes to the dependency tree, enabled features, licenses or binary
distribution before adopting them. To switch bindings, replace
`open_database` in the [server] and run the same persistence tests.

[lock]: ../../Cargo.lock
[server]: ../../crates/server/src/main.rs
[tests]: ../../crates/server/tests/database.rs
