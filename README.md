# Bonsai

Bonsai turns meaningful feedback into a flowering bonsai tree. Each
message adds one flower. The 2D view is available as a local preview.
A shared web service and 3D view are planned.

## Try the 2D tree

Run `pnpm dev` with Python 3 available, then open
[the preview](http://127.0.0.1:5173/). You can also open
[`web/index.html`](web/index.html) directly in a browser.

The first tree starts with zero flowers. Choose **Leave a message** to
add the first bloom, then select the flower to read it. Use **New tree**
to choose a name and flower limit, and **My trees** to revisit earlier trees.
The preview stores trees and messages in this browser's local storage.
It runs independently of the SQLite server.

Each tree gets a random 32-bit seed at creation. The [generator](web/bonsai.js)
uses that seed to build the branches and choose 25 flowering spots among
the leaves. The first message always uses the first spot, the second uses
the second spot, and so on. Adding a message or resizing the window leaves
earlier flowers in place. Older trees get their seed on the first visit.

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

Use `pnpm run lint` to check the server. Run `pnpm test` for the server,
tree generation and browser storage tests. Add Rust dependencies
with `pnpm --dir crates/server add crate:<name>` after following the
[dependency review process](doc/ddr/README.md).
