---
number: 2
title: 'Use axum'
status: proposed
date: 2026-12-22
package: "axum"
source: "cargo"
source_url: "pkg:cargo/axum@0.8.9"
version: "0.8.9"
scope: "server runtime"
license: "MIT"
license_review: pending
owner: "Bonsai maintainers"
---

# Use axum

## Context and Problem Statement

The Node preview server needed the web directory at runtime and launched
the Rust CLI for each database operation. One executable needs an HTTP
listener and routing in Rust. `pnpm ddr list` showed only [rusqlite], which
handles SQLite. Rust's `include_bytes!` already handles asset embedding.

## Considered Options

* Axum provides method routing, HEAD handling and bounded request bodies.
  Enable only `http1` and `tokio` in the [manifest].
* A custom TCP listener would put HTTP framing, connection reuse and
  malformed requests under our maintenance.
* The MIT or Apache-2.0 licensed `tiny_http` has fewer dependencies. Its
  synchronous request readers would need extra care to keep slow clients
  from holding up other requests.

## License Review

The inventory below covers the HTTP stack, including [Tokio] and
[serde_json]. The [rusqlite] inventory covers SQLite and its build tools.
On 2026-12-22 the inventory was checked against [Cargo.lock], the manifests
and license files in `.pnpm/crates/crates-io/<name>-<version>/`. Reproduce
with `pnpm install --frozen-lockfile`, then compare
`pnpm exec cargo tree --frozen --target all` with the host tree from
`pnpm exec cargo tree --frozen`.

Each row lists the immediate parents, including shared dependencies.
The proposed choice is MIT wherever available. Keep the applicable
copyright, permission and license texts with redistributed components.
Include `atomic-waker`'s third-party notice, both licenses in `matchit`
(including `LICENSE.httprouter`), the Apache-2.0 license for `sync_wrapper`
and the Unicode notice for `unicode-ident` where distributed. Maintainer
review is pending.

| Component and version | Parents | Declared license |
| --- | --- | --- |
| atomic-waker 1.1.2 | hyper | Apache-2.0 OR MIT |
| axum 0.8.9 | server | MIT |
| axum-core 0.5.6 | axum | MIT |
| bytes 1.12.2 | axum, axum-core, http, http-body, http-body-util, hyper, hyper-util | MIT |
| futures-core 0.3.34 | axum-core, futures-util, http-body-util, hyper, tower | MIT OR Apache-2.0 |
| futures-task 0.3.34 | futures-util | MIT OR Apache-2.0 |
| futures-util 0.3.34 | axum, tower | MIT OR Apache-2.0 |
| http 1.6.0 | axum, axum-core, http-body, http-body-util, hyper, hyper-util | MIT OR Apache-2.0 |
| http-body 1.1.0 | axum, axum-core, http-body-util, hyper, hyper-util | MIT |
| http-body-util 0.1.5 | axum, axum-core | MIT |
| httparse 1.10.1 | hyper | MIT OR Apache-2.0 |
| httpdate 1.0.4 | hyper | MIT OR Apache-2.0 |
| hyper 1.13.1 | axum, hyper-util | MIT |
| hyper-util 0.1.22 | axum, server | MIT |
| itoa 1.0.19 | axum, http, hyper, serde_json | MIT OR Apache-2.0 |
| libc 0.2.191 | mio, socket2, tokio | MIT OR Apache-2.0 |
| matchit 0.8.4 | axum | MIT AND BSD-3-Clause |
| memchr 2.8.4 | axum, serde_json | Unlicense OR MIT |
| mime 0.3.18 | axum, axum-core | MIT OR Apache-2.0 |
| mio 1.2.6 | tokio | MIT |
| percent-encoding 2.3.2 | axum | MIT OR Apache-2.0 |
| pin-project-lite 0.2.19 | axum, axum-core, futures-util, http-body-util, hyper, hyper-util, tokio, tower | Apache-2.0 OR MIT |
| proc-macro2 1.0.107 | quote, serde_derive, syn, tokio-macros | MIT OR Apache-2.0 |
| quote 1.0.47 | serde_derive, syn, tokio-macros | MIT OR Apache-2.0 |
| serde 1.0.230 | serde_json | MIT OR Apache-2.0 |
| serde_core 1.0.230 | axum, serde, serde_json | MIT OR Apache-2.0 |
| serde_derive 1.0.230 | serde_core | MIT OR Apache-2.0 |
| serde_json 1.0.157 | server | MIT OR Apache-2.0 |
| slab 0.4.12 | futures-util | MIT |
| smallvec 1.16.7 | hyper, rusqlite | MIT OR Apache-2.0 |
| socket2 0.6.7 | tokio | MIT OR Apache-2.0 |
| syn 3.0.10 | serde_derive, tokio-macros | MIT OR Apache-2.0 |
| sync_wrapper 1.0.3 | axum, axum-core, tower | Apache-2.0 |
| tokio 1.54.2 | axum, hyper, hyper-util, server, tower | MIT |
| tokio-macros 2.7.2 | tokio | MIT |
| tower 0.5.3 | axum | MIT |
| tower-layer 0.3.3 | axum, axum-core, tower | MIT |
| tower-service 0.3.3 | axum, axum-core, hyper-util, tower | MIT |
| unicode-ident 1.0.27 | proc-macro2, syn | (MIT OR Apache-2.0) AND Unicode-3.0 |
| wasi 0.11.1+wasi-snapshot-preview1 | mio | Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT |
| windows-link 0.2.1 | windows-sys | MIT OR Apache-2.0 |
| windows-sys 0.61.2 | mio, socket2, tokio | MIT OR Apache-2.0 |
| zmij 1.0.23 | serde_json | MIT |

The Rust code runs on the host. The browser receives only the existing
web files. The macro tools (`tokio-macros`, `proc-macro2`, `quote`, `syn`
and `unicode-ident`) run at build time. Cargo resolves `serde` and
`serde_derive` through disabled `cfg(any())` edges. The WASI and Windows
bindings apply only to those targets.

## Security and Maintenance

pnpm vendors the locked sources by checksum. The [HTTP server] listens
on loopback by default, serves an explicit list of files and refuses
public writes unless enabled. Monitor the Axum and Hyper release notes
for changes to HTTP parsing and body limits.

## Decision Outcome

Propose Axum for the HTTP routes. It adds an async runtime and its
dependencies. Both the CLI and HTTP handlers use the same database code.

### Confirmation

On macOS arm64 with Rust 1.100.1, `pnpm test` passed the [HTTP tests].
A copy of the binary served every asset byte for byte from an otherwise
empty directory. Unknown paths returned 404 and disabled writes returned
403 without creating a database. A release build also served concurrent
requests and reopened a tree after restart.

### Reassessment and Removal

Review feature, license, dependency or distribution changes. Replacing
the router affects the [HTTP server] and may also allow removing [Tokio].
Keep the same HTTP tests for any replacement.

[Cargo.lock]: ../../Cargo.lock
[HTTP server]: ../../crates/server/src/http.rs
[HTTP tests]: ../../test/server.test.js
[manifest]: ../../crates/server/Cargo.toml
[rusqlite]: 0001-use-rusqlite.md
[serde_json]: 0003-use-serde-json.md
[Tokio]: 0004-use-tokio.md
