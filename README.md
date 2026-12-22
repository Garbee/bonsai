# Bonsai

Bonsai turns meaningful feedback into a flowering bonsai tree. Each
message adds one flower. The 2D preview stores tree details in SQLite.
Messages and the **My trees** list stay in each browser.

## Create a tree

By default, only the server operator can create trees. From the repository
root with pnpm and a C compiler available, run the following commands.

```sh
pnpm install --frozen-lockfile
pnpm start create-tree "Gratitude Tree" 10
pnpm dev
```

The `create-tree` command prints a path starting with `/?tree=`. Append
it to `http://127.0.0.1:5173` to open the tree. The flower limit is optional
and defaults to 25. Run the command again to create another tree.

Anyone with the link can see the same tree name, branches and flower limit.
Choose **Leave a message** to add a bloom, then select the flower to read
it. Use **My trees** to revisit trees opened in this browser. To try a
sample tree offline, open [the preview](web/index.html) directly.

## Allow public tree creation

Set `BONSAI_ALLOW_PUBLIC_TREE_CREATION=true` when starting the web server
to let anyone who can reach it use **New tree**.

```sh
BONSAI_ALLOW_PUBLIC_TREE_CREATION=true pnpm dev
```

Only the exact value `true` enables public creation. Otherwise the button
stays hidden and the server rejects `POST /api/trees` with HTTP 403.
Restart without the variable to turn creation off. Existing links, the
server command and automatic rollover keep working in either mode.

## How trees grow

Each tree gets a random 32-bit seed at creation. The [generator](web/bonsai.js)
uses that seed to build the branches and choose 25 flowering spots among
the leaves. The first message always uses the first spot, the second uses
the second spot, and so on. Adding a message or resizing the window leaves
earlier flowers in place. Older trees get their seed on the first visit.

You set the flower limit for each tree, up to **25 flowers**. As soon as the
last flower blooms, the browser freezes the tree and automatically starts
a new one locally. For example, with a limit of 10 flowers, the tenth
message completes the first tree. The eleventh adds the first flower to
the next tree.

## Who is the feedback for?

The [SQLite feedback draft](doc/database.md) covers three recipient modes
for shared feedback, flower positions and automatic rollover.

- **One person** — Collect notes of appreciation for someone specific.
- **A group** — Invite people to share feedback with an entire team or community.
- **Open-ended** — Let each contributor decide who their message is for.

## Server database

pnpm installs the pinned Rust toolchain and the crates in `Cargo.lock`.
The server builds SQLite from source. Run `pnpm start` without arguments
to initialize the database and exit. This creates or opens
`data/bonsai.sqlite`, ensures the form, tree and starter feedback tables
exist and preserves existing messages. Set `BONSAI_DATABASE_PATH` to use
another file. Use the same path for the CLI and web server. Relative paths
use the process's working directory.

Use `pnpm run lint` to check the server. Run `pnpm test` for the server,
schema draft, tree generation and browser storage tests. Add Rust dependencies
with `pnpm --dir crates/server add crate:<name>` after following the
[dependency review process](doc/ddr/README.md).
