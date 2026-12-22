-- Also set these before opening a write transaction on each server connection.
PRAGMA foreign_keys = ON;
PRAGMA recursive_triggers = ON;

-- One row is one flower. Both renderers use the same one-based position.
CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY,
    tree_id INTEGER NOT NULL REFERENCES trees(id),
    position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 25),
    message TEXT NOT NULL CHECK (length(trim(message, char(9, 10, 11, 12, 13, 32))) > 0),
    sender_name TEXT CHECK (length(trim(sender_name, char(9, 10, 11, 12, 13, 32))) > 0),
    recipient_name TEXT CHECK (length(trim(recipient_name, char(9, 10, 11, 12, 13, 32))) > 0),
    submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tree_id, position)
) STRICT;

CREATE VIEW IF NOT EXISTS growing_trees AS
SELECT t.id AS tree_id, t.form_id, t.number, t.seed, t.flower_limit, f.public_id, f.recipient_mode,
       (SELECT count(*) + 1 FROM feedback WHERE tree_id = t.id) AS next_position
FROM trees AS t JOIN forms AS f ON f.id = t.form_id
WHERE t.frozen_at IS NULL;

CREATE VIEW IF NOT EXISTS flowers AS
SELECT f.public_id, t.number AS tree_number, t.seed, m.position, m.message, m.sender_name,
       coalesce(f.fixed_recipient, m.recipient_name) AS recipient_name, m.submitted_at
FROM feedback AS m
JOIN trees AS t ON t.id = m.tree_id
JOIN forms AS f ON f.id = t.form_id;

-- An insert trigger also covers existing databases without changing old messages.
CREATE TRIGGER IF NOT EXISTS limit_message_length BEFORE INSERT ON feedback
BEGIN
    -- SQLite's length() stops at the first NUL.
    SELECT raise(ABORT, 'message cannot contain NUL')
    WHERE instr(NEW.message, char(0)) > 0;

    -- Each code point above U+FFFF costs one extra UTF-16 unit. Only
    -- messages of 151 to 300 code points need a scan to decide the limit.
    SELECT raise(ABORT, 'message exceeds 300 UTF-16 code units')
    WHERE length(NEW.message) + (
        WITH RECURSIVE positions(i) AS (
            SELECT length(NEW.message) WHERE length(NEW.message) BETWEEN 151 AND 300
            UNION ALL
            SELECT i - 1 FROM positions WHERE i > 1
        )
        SELECT count(*) FROM positions WHERE unicode(substr(NEW.message, i, 1)) > 0xFFFF
    ) > 300;
END;

CREATE TRIGGER IF NOT EXISTS validate_flower BEFORE INSERT ON feedback
BEGIN
    SELECT raise(ABORT, 'expected the next position on a growing tree')
    WHERE NOT EXISTS (
        SELECT 1 FROM growing_trees
        WHERE tree_id = NEW.tree_id AND next_position = NEW.position
    );
    SELECT raise(ABORT, 'supply a recipient exactly when the form is open-ended')
    FROM growing_trees
    WHERE tree_id = NEW.tree_id AND (recipient_mode = 'open') <> (NEW.recipient_name IS NOT NULL);
END;

-- Closing the old tree and creating its successor are part of the same insert.
CREATE TRIGGER IF NOT EXISTS finish_tree AFTER INSERT ON feedback
WHEN NEW.position = (SELECT flower_limit FROM trees WHERE id = NEW.tree_id)
BEGIN
    UPDATE trees SET frozen_at = NEW.submitted_at WHERE id = NEW.tree_id;
    INSERT INTO trees (form_id, number, flower_limit)
    SELECT t.form_id, t.number + 1, f.default_flower_limit
    FROM trees AS t JOIN forms AS f ON f.id = t.form_id
    WHERE t.id = NEW.tree_id;
END;

CREATE TRIGGER IF NOT EXISTS protect_tree BEFORE UPDATE ON trees
WHEN OLD.frozen_at IS NOT NULL
  OR NEW.id <> OLD.id OR NEW.form_id <> OLD.form_id OR NEW.number <> OLD.number OR NEW.seed <> OLD.seed
  OR NEW.created_at <> OLD.created_at
  OR (NEW.flower_limit <> OLD.flower_limit AND EXISTS (SELECT 1 FROM feedback WHERE tree_id = OLD.id))
  OR (NEW.frozen_at IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM feedback WHERE tree_id = OLD.id AND position = NEW.flower_limit
  ))
BEGIN
    SELECT raise(ABORT, 'cannot change this tree');
END;

CREATE TRIGGER IF NOT EXISTS prevent_feedback_update BEFORE UPDATE ON feedback
BEGIN
    SELECT raise(ABORT, 'feedback is append-only');
END;

CREATE TRIGGER IF NOT EXISTS prevent_feedback_delete BEFORE DELETE ON feedback
BEGIN
    SELECT raise(ABORT, 'feedback is append-only');
END;
