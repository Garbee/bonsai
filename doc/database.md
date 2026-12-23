# Bonsai database

The [server initializer][server] installs the [tree schema][trees] and
[feedback schema][schema] in one transaction. Run `pnpm test` to exercise
the [schema tests][tests] and [HTTP tests][http-tests] on disposable databases.

## Public reads and private write access

`server create-tree TITLE [LIMIT] [OPTIONS]` creates an open-ended form, its first
tree and a key in one transaction. The CLI prints the public path and
the key on separate lines. The [web server][http] allows `POST /api/trees`
only when `BONSAI_ALLOW_PUBLIC_TREE_CREATION=true`. Its 201 response has
the public path in `Location` and the private `accessKey` in the JSON body.
Each IP address can create one tree every 5 minutes. Earlier requests return
HTTP 429 with the remaining seconds in `Retry-After`.

The optional JSON fields `background` and `holder` correspond to the
`--background` and `--holder` command options. A background can be
`valley` (default), `blossom`, `moonrise`, `noel`, `evergreen` or `starlight`.
A holder can be `jade` (default), `terracotta`, `porcelain`, `cranberry`,
`holly` or `frost`. The form stores both choices
so every numbered tree under the link returns them, including in the
response to a message submission.

The server generates 20 random bytes independently of the public ID and
encodes them as 40 lowercase hexadecimal characters. It stores a BLAKE3
hash of that text. The operator can issue a replacement with
`server rotate-tree-key TREE_ID`. The earlier `rotate-key` spelling also
works. Both require the public ID in the link’s `tree` parameter.
Only the matching form’s key changes. Its rollover trees share that key,
and keys for other public IDs keep working.

| Request | Access and result |
| --- | --- |
| `GET /api/trees/{id}` | Public first tree, including ordered messages and sender names |
| `GET /api/trees/{id}/{number}` | Public numbered tree, starting at 1 |
| `GET /api/trees/{id}/sync/{first}` | Up to 16 public trees in order, starting at the requested number |
| `POST /api/trees/{id}/messages` | Requires `Authorization: Bearer <key>`. Returns the updated tree with HTTP 201 |

Send a JSON object with a nonblank `text` and an optional `sender`.
The limits are 300 and 60 UTF-16 code units respectively. An omitted
or blank sender displays as Anonymous. The [submission handler][messages]
compares the supplied key’s hash with the form’s hash in the same write
transaction as the insert. Missing, wrong or revoked keys return HTTP 403.
Reading a tree never returns a key or hash. The public `writable` flag
indicates whether the form has a key.

### Retry a message safely

Send an `Idempotency-Key` header with a random value of 16 to 128 characters.
If the response gets lost, repeat the request with the same header, text and
sender. The server adds one flower and returns the original response each
time, even after the tree fills up. The same key with a different message
returns HTTP 422 and adds nothing. A malformed key returns HTTP 400.
Requests without the header add a flower every time.

The [`submissions` table][submissions] links a BLAKE3 hash of each key to
its flower. Keys belong to one form and don't expire. The browser keeps the
key with the draft, so a retry after a reload still counts as the same message.

## Message delivery and offline reading

The [browser][sync] follows one public link at a time. A sync response
contains a JSON array of complete tree snapshots in tree number order.
Each message array follows SQLite flower position order. To catch up, use
the last number returned as the start of the next page. This overlap also
captures any flowers added to that tree during the request.

Once the page contains one tree, send its `ETag` in `If-None-Match` on the
same URL. The server immediately returns a changed page. If unchanged, it
waits up to 25 seconds for a commit on that link and rechecks SQLite.
It returns the new page or HTTP 304 if unchanged. If too many readers are
already waiting, an unchanged page returns HTTP 429 at once. Check again
after the seconds in `Retry-After`. A rollover includes both
the completed tree and its successor. Clients keep the selected tree in
view while receiving updates.

IndexedDB stores public snapshots by public ID and tree number, including
the seed, appearance, flower limit and ordered messages. After a disconnect
the browser resumes from the first unfinished tree or gap. An older
snapshot cannot overwrite one with more flowers. The [service worker][worker]
caches the embedded app files for offline navigation. API requests bypass
the worker cache. Access keys and unsent messages stay out of the database.

## One form, many trees

| Table | One row represents | Identity |
| --- | --- | --- |
| `forms` | A feedback form with its recipient, flower limit, background and holder | A stable `public_id` for sharing |
| `form_keys` | The current key hash for one form and all its trees | The form ID |
| `trees` | One tree in the form's history, with its own seed, limit and freeze time | A form and a tree number, starting at 1 |
| `feedback` | One message and its flower, with an optional sender name | A tree and a position, starting at 1 |
| `submissions` | The key a client sent with a message, stored as a hash | The form ID and key hash |

Each table except `submissions` has an integer primary key for internal references.
Timestamps default to UTC. A form starts with one empty tree.

Each tree gets a random unsigned 32-bit `seed` when it is created, including
on rollover. The seed stays fixed for the tree's lifetime. Read it from
`growing_trees` even when the tree is empty. The 2D renderer uses the seed
to draw the branches and places each message at index `position - 1` in
the resulting list of flower locations.

| Recipient mode | `forms.fixed_recipient` | `feedback.recipient_name` |
| --- | --- | --- |
| `person` | Person's name | Must be null |
| `group` | Team or community name | Must be null |
| `open` | Must be null | Contributor supplies a name for each message |

The web app uses the tree title as the recipient for open-ended messages.
The schema also allows a contributor to name a specific recipient.
Open-ended messages share one tree even when they name different people.
The `flowers` view resolves the recipient in all three modes. Both renderers
use the same positions, so switching between 2D and 3D keeps each flower
associated with its message.

## Writing and reading feedback

Enable `PRAGMA foreign_keys = ON` and `PRAGMA recursive_triggers = ON` on
every connection. The latter makes the delete guards apply to SQLite's
`REPLACE` operation too.

SQLite rejects new messages longer than 300 UTF-16 code units, including
direct inserts into `feedback`. For example, 🌸 counts as two units, just
as it does in the editor. The trigger also rejects embedded NULs. A rejected
insert leaves the flower position available.

For a database fixture, create a form and keep its public identifier.
Direct SQL bypasses the HTTP access check. A form inserted this way
stays read-only on the web until the operator runs `rotate-tree-key`.

```sql
INSERT INTO forms (title, recipient_mode, fixed_recipient, default_flower_limit)
VALUES ('Thank you, Alex', 'person', 'Alex', 10)
RETURNING public_id;
```

Use the [submission statement][submit] with four bound parameters.
Pass `:public_id` and `:message` for every submission. Bind `:sender_name`
to a display name or null, and `:recipient_name` according to the table above.
An unknown public ID returns no row. A successful write returns the feedback
ID, tree ID and flower position.

The statement selects the next position from `growing_trees` and writes the
message in one operation. On message 10, a trigger freezes tree 1 and creates
tree 2 in the same transaction. If either step fails, the message rolls back.
Message 11 lands at position 1 on tree 2. Reading a past tree always uses its
own number.

```sql
SELECT seed, position, message, sender_name, recipient_name, submitted_at
FROM flowers
WHERE public_id = :public_id AND tree_number = :tree_number
ORDER BY position;
```

## Decisions to review

- A tree accepts 1 to 25 flowers. The form default starts at 25. Changing it
  affects future trees. An empty tree's limit can also be set individually.
- A form keeps its recipient for its lifetime. Changing recipients requires a
  new form so that old messages retain their original meaning.
- Submissions are append-only, including on growing trees. If moderation or
  removal is needed, decide how a hidden flower affects its position and the
  point at which a tree freezes.
- Names are display text. Anyone with a link’s current key can post to
  its growing tree. Rotating that key revokes access for its holders.

## Upgrading an older database

Run `./server` without arguments (or `pnpm start` in development) against
the existing database to install the message limit. This preserves longer
messages already on the trees. Running `./server serve` alone does not
upgrade the schema, except that the first message sent with an
`Idempotency-Key` adds the `submissions` table.

The initializer renames the original `feedback(id, message)` table to
`legacy_feedback`. Its rows have no form or recipient and stay private.
Public lookups leave the database untouched. Forms created before the
appearance options were added use `valley` and `jade` both before and after
initialization. The first upgrade to `user_version = 1` expands the
appearance checks and preserves each form’s saved choices.
Forms without a key remain readable and need a key from
`rotate-tree-key` before accepting shared messages.
Existing browser-only messages stay in local private copies under
**My trees**. Older bookmarks in local storage keep their last seen count.
Opening a bookmark online downloads its snapshots into IndexedDB.

[schema]: ../crates/server/sql/schema.sql
[trees]: ../crates/server/sql/trees.sql
[http]: ../crates/server/src/http.rs
[http-tests]: ../test/server.test.js
[messages]: ../crates/server/src/messages.rs
[server]: ../crates/server/src/main.rs
[submissions]: ../crates/server/sql/submissions.sql
[submit]: ../crates/server/sql/submit_feedback.sql
[sync]: ../web/sync.js
[tests]: ../crates/server/tests/schema.rs
[worker]: ../web/sw.js
