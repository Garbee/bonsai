# Bonsai database

The [server initializer][server] uses the [tree schema][trees] alongside
the original two-column feedback table. `server create-tree TITLE [LIMIT]`
inserts an open-ended form. A trigger creates its first tree in the same
statement. The [web server][http] permits visitors to run that operation
only when `BONSAI_ALLOW_PUBLIC_TREE_CREATION=true`. The browser stores
messages and rollover trees locally.

The rest of this document describes the shared feedback draft. On a new
database, load the [tree schema][trees] followed by the [feedback
schema][schema]. Run `pnpm test` to try the [schema tests][tests] in
memory without changing the server's SQLite file.

## One form, many trees

| Table | One row represents | Identity |
| --- | --- | --- |
| `forms` | A feedback form, its intended recipient and its default flower limit | A stable `public_id` for sharing |
| `trees` | One tree in the form's history, with its own seed, limit and freeze time | A form and a tree number, starting at 1 |
| `feedback` | One message and its flower, with an optional sender name | A tree and a position, starting at 1 |

Each table also has an integer primary key for internal references.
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

Open-ended messages share one tree even when they name different people.
The `flowers` view resolves the recipient in all three modes. Both renderers
use the same positions, so switching between 2D and 3D keeps each flower
associated with its message.

## Writing and reading feedback

Enable `PRAGMA foreign_keys = ON` and `PRAGMA recursive_triggers = ON` on
every connection. The latter makes the delete guards apply to SQLite's
`REPLACE` operation too.

Create a form and keep the returned identifier for its public link.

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
- Names are display text. Form ownership, sign-in and access permissions
  remain open product decisions. A public ID identifies a form and confers
  no management rights.

## Moving beyond the starter table

The starter `feedback(id, message)` rows contain no form or recipient.
Before switching startup to this schema, map any existing messages to a
chosen form and import them in ID order through the submission statement.
Verify the row count and tree positions before retiring the original table.

[schema]: ../crates/server/sql/schema.sql
[trees]: ../crates/server/sql/trees.sql
[http]: ../crates/server/src/http.rs
[server]: ../crates/server/src/main.rs
[submit]: ../crates/server/sql/submit_feedback.sql
[tests]: ../crates/server/tests/schema.rs
