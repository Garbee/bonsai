# Bonsai

Bonsai turns meaningful feedback into a flowering bonsai tree. Each
message adds one flower. Anyone with a tree link can read its messages.
Adding a message requires that tree’s private access key.

## Create a tree

By default, only the server operator can create trees. From the repository
root with pnpm and a C compiler available, run the following commands.

```sh
pnpm install --frozen-lockfile
pnpm start create-tree "Gratitude Tree" 10
pnpm dev
```

The first line from `create-tree` is the public path starting with `/?tree=`.
Append it to `http://127.0.0.1:5173` to open the tree locally. The second
line contains the private access key. **Save the key now.** The server
stores only its hash. The flower limit is optional and defaults to 25.

To choose a background and holder, add either or both options after the
tree name and optional flower limit.

```sh
pnpm start create-tree "Gratitude Tree" 10 --background blossom --holder porcelain
```

| Option | Default | Other choices |
| --- | --- | --- |
| `--background` | `valley` | `blossom`, `moonrise`, `noel`, `evergreen`, `starlight` |
| `--holder` | `jade` | `terracotta`, `porcelain`, `cranberry`, `holly`, `frost` |

For Christmas, try the snowy village of Noël with a red bowl painted
with gold stars. Evergreen pairs pine boughs and ornaments with the Holly
pot. Starlight pairs the northern lights with Frost’s white snowflakes.
You can mix any background and holder.

```sh
pnpm start create-tree "Christmas Wishes" --background noel --holder cranberry
```

Everyone opening the link sees the same theme and holder. In
[3D](#view-the-tree), the tree’s seed shapes a whole valley that turns with
the tree. The 2D view, creation preview, prints and downloaded keepsakes use
the original background artwork.
When a tree fills up, the next tree keeps both choices.

Share the public link with readers. Send the key separately to contributors.
Choose **Leave a message** and enter the key each time you add a flower.
Choose **Give me a prompt** for an idea. Your unfinished message and name
stay in this tab if you close the dialog or reload the page. Posting or
choosing **Discard draft** clears the draft. The app never saves the key.

Turn on **Haiku** in **Leave a message** to see estimated English syllable
counts as you write. Press Enter to start each line. The first three lines
have targets of 5, 7 and 5 syllables. You can post with any count. Haiku
mode stays with your draft, and only the message and name appear on the tree.

## Read messages

Select a flower or choose **Read messages**. Use the arrows, swipe across
the note, or press the left and right arrow keys to move between messages.
The highlighted flower follows along. Press **Escape** to close the reader.
In 3D, the arrow keys still turn the tree when the tree itself has focus.

New flowers open automatically without interrupting the current message.
The **new** count shows messages added since the last visit to this numbered
tree in this browser. Select the count to jump to the first new note.
Your own new flower is highlighted briefly. The app follows your device’s
reduced motion preference for blooms, rotation and scenery.

When a tree is in full bloom, choose **Read all messages** or **Download
keepsake**. The keepsake is a printable, self-contained HTML file with a
front view of the tree, all its messages and sender names. Anyone with the
file can read it offline. It contains no shared link or access key.
Choose **View next tree** when you’re ready to continue.

## Choose a reading font

Bonsai uses [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/),
made for readers with low vision, with letters that are hard to mix up. You can
switch to [OpenDyslexic](https://opendyslexic.org/), made for readers with
dyslexia, with heavier bottoms on each letter.

Choose **Font** at the top of the page, shown as **Aa** on small screens. The
choice applies only to you. The browser remembers it for every tree.

Both fonts come with the app and work offline. They cover Latin letters.
Other scripts use your device’s fonts. Both fonts use the
[SIL Open Font License](web/fonts.txt).

A downloaded keepsake uses the font you have chosen at the time and includes
it in the file. To change its font, switch in the app and download it again.

## Read trees offline

Open a link online once over HTTPS or on localhost (including `127.0.0.1`).
The browser downloads the app, backgrounds, fonts and numbered trees for that link.
Once saved, you can reopen the link or use **My trees** in the same browser
to read messages, change trees and use both 2D and 3D offline.

Opening or reloading a tree checks for a new version of the app. If the
server is unavailable, the last complete download stays available offline.
The app checks for new messages when it reconnects. Creating shared trees
and posting messages require a connection.
The browser keeps copies of messages and sender names in IndexedDB. It
doesn’t save access keys. Clearing site data removes the offline copies.

You can install Bonsai as an app from the browser menu. It opens on the last
tree you viewed. In Safari, open a tree first, then choose **Add to Home
Screen** or **Add to Dock**. The app always opens on that tree, because
Safari doesn’t share saved trees with installed apps.

If you used an older version, reopen bookmarked links online to download
their messages. Earlier browser-only messages stay in read-only private
copies. Opening [the file preview](web/index.html) directly still uses
local storage and a sample tree without a key.

## Replace one tree’s access key

Each tree you create gets its own key. To replace a lost or leaked key,
the server operator uses the 32-character `TREE_ID` after `?tree=` in
that tree’s link. Leave out any `&number=` or `&view=` suffix.

```sh
pnpm start rotate-tree-key TREE_ID
```

The new key applies only to that public link, including its rollover
trees. The previous key stops working immediately. Other public links
keep their own keys. All links and messages stay the same.

Use the same command to issue the first key for an older tree. Until
then, that tree is read-only.

## View the tree

Trees open in 2D by default, as a painting. Switch on **3D view** to step
into it. The scenery comes to life around the tree, which now stands on a
rock in the middle of a lake. Switching back returns to the painting.
Press the switch at any time, even halfway through the move.

To share a tree in 3D, copy the address while the switch is on, or add
`&view=3d` to the tree link. Switching back to 2D removes the `view`
parameter.

In 3D, drag left or right or use the buttons beside the pot to turn the
tree. With the tree focused, use the arrow keys to turn it and press
**Home** to face the front again. Turning the tree moves you around the
lake, and the sun, mist, shadows and reflections reach the tree and the
land alike. Turn the tree to find flowers hidden by leaves and branches, or
switch back to 2D to see all the flowers at once.

3D needs a browser and graphics hardware that support WebGPU, over HTTPS or
on localhost. The switch stays hidden everywhere else, and 3D links open in
2D. If the graphics device stops responding, the tree returns to 2D and you
can switch **3D view** back on. The app lowers the resolution on slower
devices to keep the scene moving.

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
directory. Run `./server --help` to see all commands and defaults, or
`./server create-tree --help` for help with a specific command.

Create a tree and start the web app from the same working directory.

```sh
./server create-tree "Gratitude Tree" 10
./server serve
```

The server listens on `127.0.0.1:5173` by default. Pass a listen address
to change it, for example `./server serve 127.0.0.1:8080`. Use
`BONSAI_DATABASE_PATH` for both commands to keep the SQLite file in a
persistent location across deployments. By default it lives at
`data/bonsai.sqlite` under the working directory.

For public deployments, serve the app over HTTPS through a reverse proxy.
Keep the Authorization header and creation response out of logs. Use
`./server rotate-tree-key TREE_ID` on the host to replace a key.

Have the proxy append the client's address to `X-Forwarded-For` and start
the server with `BONSAI_TRUST_PROXY=true`. The server then uses the last
address in that header for its limits. Set this only if clients can't
reach the server directly, since they could forge the header.

The server closes connections that take over 10 seconds to send a request's
headers or body, or that sit idle for 10 seconds. It handles up to 512
connections at once, with up to 128 from one address.

Behind a trusted proxy, that limit uses the forwarded address, and requests
over it get HTTP 503. A connection the proxy keeps open counts toward the
last visitor it served. If the proxy doesn't send `X-Forwarded-For`, all
visitors share one limit of 128.

Anyone reading a tree keeps a connection open for live updates. Up to 384
readers can wait this way, with up to 64 from one address. Further readers
check for new messages every 10 seconds, so pages still open and messages
still post on a busy server.

The server compresses HTML, CSS, JavaScript and SVG files with gzip for
browsers that accept it. It compresses each file on the first request and
keeps the result in memory.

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
In **New tree**, select a background and holder to preview them together
on a sample tree. Your tree gets its own branch shape when you create it.
The app then shows the public link and the private key separately.
Enabling public creation still requires a key for every message.

Each IP address can create one tree every 5 minutes. IPv6 addresses in the
same /64 network count as one. Earlier attempts get HTTP 429 with the wait in
`Retry-After`. Restarting the server resets the limit. `create-tree` on the
command line has no limit. Behind a reverse proxy, set
[`BONSAI_TRUST_PROXY`](#deploy-one-binary) or all visitors share one limit.

## How trees grow

Each tree gets a random 32-bit seed at creation. The [generator](web/bonsai.js)
uses that seed to build the branches and choose 25 flowering spots among
the leaves. The first message always uses the first spot, the second uses
the second spot, and so on. In 3D, the tree seed and spot number also
determine each bloom's petal count, shape and shade of pink. Adding a
message or resizing the window leaves earlier flowers unchanged. Older
trees get their seed on the first visit.

You set the flower limit for each tree, up to **25 flowers**. As soon as the
last flower blooms, the server freezes the tree and automatically starts
a new one under the same form and key. With a limit of 10 flowers, the tenth
message completes the first tree. The eleventh adds the first flower to
the next tree.

## Who is the feedback for?

The [SQLite schema](doc/database.md) supports three recipient modes.
The web app addresses messages to the named tree.

- **One person** — Collect notes of appreciation for someone specific.
- **A group** — Invite people to share feedback with an entire team or community.
- **Open-ended** — Let each contributor decide who their message is for.

## Server database

pnpm installs the pinned Rust toolchain and the crates in `Cargo.lock`.
The server builds SQLite from source. Run `pnpm start` without arguments
to initialize the database and exit. This creates or opens
`data/bonsai.sqlite` and sets up the shared feedback tables. Older starter
rows without a form stay private in `legacy_feedback`. Set `BONSAI_DATABASE_PATH` to use
another file. Use the same path for the CLI and web server. Relative paths
use the process's working directory.

Use `pnpm run lint` to check the server. Run `pnpm test` for the server,
schema, tree generation and browser storage tests. Add Rust dependencies
with `pnpm --dir crates/server add crate:<name>` after following the
[dependency review process](doc/ddr/README.md).
