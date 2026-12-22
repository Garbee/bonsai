# Bonsai

Bonsai is a planned web service that turns meaningful feedback into a flowering
bonsai tree. Each message submitted through a web form adds one flower to the
tree. The tree’s web page will offer both **2D and 3D views**.

## Who is the feedback for?

You can set up the form in three ways.

- **One person** — Collect notes of appreciation for someone specific.
- **A group** — Invite people to share feedback with an entire team or community.
- **Open-ended** — Let each contributor decide who their message is for.

## When a tree is full

You set the flower limit for each tree, up to **25 flowers**. As soon as the
last flower blooms, Bonsai freezes the tree and automatically starts a new one.

For example, with a limit of 10 flowers, the tenth message completes the first
tree. The eleventh adds the first flower to the next tree.

The [SQLite schema draft](doc/database.md) covers all three recipient modes,
flower positions and automatic rollover. Run `pnpm test` to exercise the
draft in isolation. Server startup still uses the starter table.

## Initialize the server database

From the repository root, run the following with pnpm and a C compiler
available. pnpm installs the pinned Rust toolchain and the crates in
`Cargo.lock`. The server builds SQLite from source.

```sh
pnpm install --frozen-lockfile
pnpm start
```

The `server` binary creates or opens `data/bonsai.sqlite`, ensures the
`feedback` table exists, then exits. Running it again preserves existing
messages. Set `BONSAI_DATABASE_PATH` to choose a different file on persistent
storage. Relative paths use the process's working directory.

Use `pnpm run lint` and `pnpm test` to check the server. Add Rust dependencies
with `pnpm --dir crates/server add crate:<name>` after following the
[dependency review process](doc/ddr/README.md).
