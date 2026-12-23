---
number: 8
title: 'Use flate2'
status: proposed
date: 2026-12-23
package: "flate2"
source: "cargo"
source_url: "pkg:cargo/flate2@1.1.11"
version: "1.1.11"
scope: "server runtime"
license: "MIT OR Apache-2.0"
license_review: pending
owner: "Bonsai maintainers"
---

# Use flate2

## Context and Problem Statement

The [server] sends its HTML, CSS and JavaScript uncompressed, about 240 KB
on a first visit. One binary should serve them compressed without a build
step or a reverse proxy. None of the packages found by `pnpm ddr list`
can compress data.

## Considered Options

* `flate2` writes gzip, which every browser accepts over HTTP and HTTPS.
  The [manifest] enables only its Rust implementation, `miniz_oxide`.
* The MIT-licensed `tower-http` middleware also negotiates encodings. It
  uses `flate2` through several more packages and compresses every response
  again. The embedded files never change while the server runs, so the
  server can compress each one once.
* Brotli makes smaller files, but browsers accept it only over HTTPS and it
  needs a larger encoder.
* Compressing files before the build would add generated files to keep in
  step with the originals.

## License Review

On 2026-12-23 the manifests and license files in
`.pnpm/crates/crates-io/<name>-<version>/` were checked against
[Cargo.lock] and `pnpm exec cargo tree --frozen --target all -p flate2`.
Choose MIT throughout and keep the copyright and permission notices with
redistributions. Maintainer review is pending.

| Component and version | Parent | Declared license |
| --- | --- | --- |
| flate2 1.1.11 | server | MIT OR Apache-2.0 |
| crc32fast 1.5.6 | flate2 | MIT OR Apache-2.0 |
| cfg-if 1.0.5 | crc32fast | MIT OR Apache-2.0 |
| miniz_oxide 0.9.1 | flate2 | MIT OR Zlib OR Apache-2.0 |
| adler2 2.0.1 | miniz_oxide | 0BSD OR MIT OR Apache-2.0 |
| simd-adler32 0.3.10 | miniz_oxide | MIT |

The [BLAKE3 inventory][blake3] already covers `cfg-if`. The default features
would also add `zlib-rs` under the Zlib license, so the manifest turns them off.

## Security and Maintenance

pnpm verifies the locked sources by checksum. The server compresses only its
own embedded files. It never decompresses input or compresses messages and
access keys, so response sizes reveal nothing about them.

## Decision Outcome

Propose `flate2` with the `rust_backend` feature. The server compresses each
text file on its first request and keeps the result in memory.

### Confirmation

The [HTTP tests] check that compressed files unpack to the originals, that
clients without gzip support get the plain files, and that images are sent as
they are. On macOS arm64 with Rust 1.100.1, the page, styles and scripts
shrank from 239 KB to 78 KB.

### Reassessment and Removal

Review licenses, features and dependency paths on updates. If a reverse proxy
or CDN always compresses responses, remove the package and send the plain files.

[blake3]: 0006-use-blake3.md#license-review
[Cargo.lock]: ../../Cargo.lock
[HTTP tests]: ../../test/server.test.js
[manifest]: ../../crates/server/Cargo.toml
[server]: ../../crates/server/src/http.rs
