# Bonsai

Bonsai turns meaningful feedback into a flowering bonsai tree. Each
message adds one flower. The server stores tree details in SQLite.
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

Switch on **3D view** to turn the tree. Drag left or right, use the buttons
beside the pot, or focus the tree and use the arrow keys. Press **Home**
to face the front again. Turn the tree to find flowers hidden by leaves
and branches, or switch back to 2D to see all the flowers at once.

## Deploy one binary

Build for the target operating system and CPU. The existing `rusqlite`
dependency uses a C compiler on the build machine to compile SQLite from
source. Rust embeds the web files directly.

```sh
pnpm install --frozen-lockfile
pnpm run build --release
```

Copy `target/release/server` to the host. It includes the web assets and
SQLite engine. The host needs no Node.js, pnpm, Rust toolchain or `web/`
directory. Run both commands from the same working directory.

```sh
./server create-tree "Gratitude Tree" 10
./server serve
```

The server listens on `127.0.0.1:5173` by default. Pass a listen address
to change it, for example `./server serve 127.0.0.1:8080`. Use
`BONSAI_DATABASE_PATH` for both commands to keep the SQLite file in a
persistent location across deployments. By default it lives at
`data/bonsai.sqlite` under the working directory.

Rebuild the binary after editing assets. During development, restart
`pnpm dev` to pick up changes. Register new files in the
[asset list](crates/server/src/http.rs).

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
the second spot, and so on. In 3D, the tree seed and spot number also
determine each bloom's petal count, shape and shade of pink. Adding a
message or resizing the window leaves earlier flowers unchanged. Older
trees get their seed on the first visit.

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
