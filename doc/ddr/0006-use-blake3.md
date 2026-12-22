---
number: 6
title: 'Use blake3'
status: proposed
date: 2026-12-22
package: "blake3"
source: "cargo"
source_url: "pkg:cargo/blake3@1.8.9"
version: "1.8.9"
scope: "server runtime"
license: "CC0-1.0 OR Apache-2.0 OR Apache-2.0 WITH LLVM-exception"
license_review: pending
owner: "Bonsai maintainers"
---

# Use blake3

## Context and Problem Statement

The [server] needs to check [random form keys][keys] without storing
usable credentials in SQLite. The database, HTTP, JSON and runtime
packages found by `pnpm ddr list` lack a cryptographic digest with
constant-time equality.

## Considered Options

* `blake3` offers a 32-byte digest with constant-time comparison against
  the stored array. The [manifest] enables its pure Rust implementation.
* Keeping plaintext would let anyone with a database backup submit
  messages. Implementing our own hash or comparison would put algorithm
  correctness and compiler-dependent timing behavior under our care.
* The MIT or Apache-2.0 licensed `sha2` also provides a suitable digest.
  Its byte output would need a separate constant-time comparison API.

## License Review

On 2026-12-22 the manifests and license files in
`.pnpm/crates/crates-io/<name>-<version>/` were checked against
[Cargo.lock] and `pnpm exec cargo tree --frozen --target all -p blake3`.
Choose CC0-1.0 for BLAKE3, MIT-0 for `constant_time_eq` and MIT elsewhere.
Keep the applicable notices with redistributions. Maintainer review is
pending.

| Component and version | Parent | Declared license |
| --- | --- | --- |
| blake3 1.8.9 | server | CC0-1.0 OR Apache-2.0 OR Apache-2.0 WITH LLVM-exception |
| arrayvec 0.7.9 | blake3 | MIT OR Apache-2.0 |
| cfg-if 1.0.5 | blake3 | MIT OR Apache-2.0 |
| constant_time_eq 0.6.2 | blake3 | CC0-1.0 OR MIT-0 OR Apache-2.0 |
| rustversion 1.0.23 | constant_time_eq at build time | MIT OR Apache-2.0 |
| cpufeatures 0.3.2 | blake3 on x86 and x86_64 | MIT OR Apache-2.0 |
| libc 0.2.191 | cpufeatures | MIT OR Apache-2.0 |
| cc 1.15.0 | blake3 at build time | MIT OR Apache-2.0 |
| find-msvc-tools 0.1.18 | cc | MIT OR Apache-2.0 |
| shlex 2.0.1 | cc | MIT OR Apache-2.0 |

The crate includes C and assembly implementations covered by its licenses.
The pure Rust build omits them. Cargo does not use the bundled CMake
project, including its MIT or CC0-1.0 helper and optional TBB configuration.
The compiler helpers and procedural macro run only at build time.

## Security and Maintenance

pnpm verifies vendored sources by checksum. The [message handler][messages]
compares a BLAKE3 Hash directly with the stored array. Both issuance and
verification hash the exact hexadecimal text. The design assumes
server-generated random keys. User-chosen passwords would need a separate
password hashing design. Track upstream fixes for the hash and equality
implementations.

## Decision Outcome

Propose `blake3` for access key verification. The database holds only
the verifier, so operators replace lost keys.

### Confirmation

On macOS arm64 with Rust 1.100.1, `pnpm test` passed the [HTTP tests].
The SQLite file did not contain the generated key. Correct keys worked
across rollover and server restarts. Incorrect, revoked and cross-form
keys returned 403 and left the messages unchanged.

### Reassessment and Removal

Review licenses, features and dependency paths on updates. Changing the
digest would require versioned verifiers or issuing new form keys.

[Cargo.lock]: ../../Cargo.lock
[server]: ../../crates/server/src/main.rs
[keys]: 0005-use-getrandom.md
[manifest]: ../../crates/server/Cargo.toml
[messages]: ../../crates/server/src/messages.rs
[HTTP tests]: ../../test/server.test.js
