---
number: 5
title: 'Use getrandom'
status: proposed
date: 2026-12-22
package: "getrandom"
source: "cargo"
source_url: "pkg:cargo/getrandom@0.4.4"
version: "0.4.4"
scope: "server runtime"
license: "MIT OR Apache-2.0"
license_review: pending
owner: "Bonsai maintainers"
---

# Use getrandom

## Context and Problem Statement

The [server] needs an unpredictable key independent of each form's public
link. `pnpm ddr list` showed SQLite, Axum, Tokio and serde_json. None
offers a portable API for requesting secret bytes from the operating
system. The browser cannot issue keys for the CLI.

## Considered Options

* `getrandom` fills a fixed buffer and reports failures to the caller.
* Reading a device file would need separate implementations and tests
  for Windows and Unix and handling for early boot and short reads.
* The MIT or Apache-2.0 licensed `rand` provides sampling and generator
  APIs beyond the one operation the server uses.

## License Review

The following inventory covers the paths in [Cargo.lock] for all targets.
On 2026-12-22 the manifests, MIT license files and the `r-efi` AUTHORS
file in `.pnpm/crates/crates-io/<name>-<version>/` were checked against
`pnpm exec cargo tree --frozen --target all -p getrandom`.
Choose MIT throughout and retain copyright and permission notices with
redistributions. Maintainer review is pending.

| Component and version | Parent | Declared license |
| --- | --- | --- |
| getrandom 0.4.4 | server | MIT OR Apache-2.0 |
| cfg-if 1.0.5 | getrandom | MIT OR Apache-2.0 |
| libc 0.2.191 | getrandom on supported platforms | MIT OR Apache-2.0 |
| r-efi 7.2.0 | getrandom on UEFI with the EFI backend | MIT OR Apache-2.0 OR LGPL-2.1-or-later |

The server uses the platform backend at runtime. The UEFI path is absent
on macOS. The MIT option in AUTHORS covers that path if ever enabled.

## Security and Maintenance

pnpm vendors the locked sources by checksum. Key issuance asks the OS
for 20 bytes and propagates errors. A failed request leaves no new form
or replacement key. No network access is needed for generation.
Review target support and upstream security fixes on upgrades.

## Decision Outcome

Propose `getrandom` for issuing and replacing form keys. The [hashing
decision][hash] covers verification and storage.

### Confirmation

On macOS arm64 with Rust 1.100.1, `pnpm test` passed the [HTTP tests].
Two forms with identical names had distinct keys. The CLI issued a
replacement that worked immediately and invalidated the earlier key.
OS entropy failures were not simulated.

### Reassessment and Removal

Recheck licenses, target backends and dependency paths on updates.
Reconsider this dependency if the Rust standard library provides a
portable, fallible cryptographic randomness API for supported targets.

[Cargo.lock]: ../../Cargo.lock
[server]: ../../crates/server/src/main.rs
[hash]: 0006-use-blake3.md
[HTTP tests]: ../../test/server.test.js
