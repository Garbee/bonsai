---
number: 4
title: 'Use tokio'
status: proposed
date: 2026-12-22
package: "tokio"
source: "cargo"
source_url: "pkg:cargo/tokio@1.54.2"
version: "1.54.2"
scope: "server runtime"
license: "MIT"
license_review: pending
owner: "Bonsai maintainers"
---

# Use tokio

## Context and Problem Statement

[Axum] uses Tokio for its listener. The [server] needs to accept multiple
browser requests while SQLite may be waiting for a file lock. The only
prior record from `pnpm ddr list` covers [rusqlite], a synchronous library.

## Considered Options

* Use Axum's existing runtime dependency directly for the TCP listener,
  a single event loop and a pool for blocking SQLite work.
* A thread per connection would require separate limits and shutdown
  handling. A second async runtime would need adapters for Axum's listener.

## License Review

The [HTTP dependency inventory][inventory] covers this version, build-time
macros and platform dependencies in [Cargo.lock]. Tokio uses MIT. Keep
notices with redistributed components, including the Unicode notice when
distributing the macro dependencies. Maintainer review is pending.

## Security and Maintenance

pnpm verifies the locked sources by checksum. The listener binds to the
configured address. Database work uses the same file permissions as the
CLI. Track runtime and socket fixes with Axum upgrades.

## Decision Outcome

Propose Tokio with the `macros`, `net`, `rt`, `sync` and `time` features.
The server uses broadcast notifications and a timeout to wake waiting
readers after a message commits. Axum and Hyper already enable both
additional features in the locked build. Only the `serve` command
starts the runtime.

### Confirmation

On macOS arm64 with Rust 1.100.1, `pnpm test` passed the [HTTP tests]
using ephemeral loopback ports. A release build served all nine files
concurrently, created a tree and read it back after a process restart.

### Reassessment and Removal

Review license, platform and feature changes. Reassess the runtime when
changing the HTTP server or SQLite execution model.

[Axum]: 0002-use-axum.md
[Cargo.lock]: ../../Cargo.lock
[HTTP tests]: ../../test/server.test.js
[inventory]: 0002-use-axum.md#license-review
[rusqlite]: 0001-use-rusqlite.md
[server]: ../../crates/server/src/http.rs
