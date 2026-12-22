---
number: 7
title: 'Use hyper-util'
status: proposed
date: 2026-12-22
package: "hyper-util"
source: "cargo"
source_url: "pkg:cargo/hyper-util@0.1.22"
version: "0.1.22"
scope: "server runtime"
license: "MIT"
license_review: pending
owner: "Bonsai maintainers"
---

# Use hyper-util

## Context and Problem Statement

`axum::serve` configures no timer, which leaves Hyper's header timeout off.
A client that stalls can hold a connection and its file descriptor
indefinitely. [Axum] doesn't expose the connection settings.

## Considered Options

* Use the `hyper-util` connection builder that Axum already uses. It accepts
  a timer and can close a connection after its current response.
* Wrap the socket in a custom Axum listener. It can't tell slow headers from
  a waiting sync request, so a deadline would interrupt valid responses.
* Rely on a reverse proxy. This leaves the server exposed when the proxy
  is missing or lacks its own timeouts.

## License Review

The [HTTP dependency inventory][inventory] covers this version and its
dependencies. [Cargo.lock] gains a direct path from the server and no new
components. Keep the MIT notice with redistributed copies. Maintainer
review is pending.

## Security and Maintenance

pnpm verifies the locked sources by checksum. The [server] now owns its
accept loop, including timeouts and the connection limit. Upgrade together
with Axum to keep a single locked version.

## Decision Outcome

Propose `hyper-util` with the `http1`, `server`, `service` and `tokio`
features. Axum already enables all four.

### Confirmation

The [HTTP tests] check that silent, partial and idle connections close.

### Reassessment and Removal

Remove this direct dependency if `axum::serve` gains connection timeouts.

[Axum]: 0002-use-axum.md
[Cargo.lock]: ../../Cargo.lock
[HTTP tests]: ../../test/server.test.js
[inventory]: 0002-use-axum.md#license-review
[server]: ../../crates/server/src/http.rs
