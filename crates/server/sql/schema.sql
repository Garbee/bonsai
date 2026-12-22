-- Draft for a new database. Set both pragmas on every connection so that
-- foreign keys and the delete guards (including REPLACE) are enforced.
PRAGMA foreign_keys = ON;
PRAGMA recursive_triggers = ON;
BEGIN IMMEDIATE;

CREATE TABLE forms (
    id INTEGER PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))) CHECK (length(public_id) > 0),
    title TEXT NOT NULL CHECK (length(trim(title, char(9, 10, 11, 12, 13, 32))) > 0),
    recipient_mode TEXT NOT NULL CHECK (recipient_mode IN ('person', 'group', 'open')),
    fixed_recipient TEXT CHECK (length(trim(fixed_recipient, char(9, 10, 11, 12, 13, 32))) > 0),
    default_flower_limit INTEGER NOT NULL DEFAULT 25 CHECK (default_flower_limit BETWEEN 1 AND 25),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((recipient_mode = 'open') = (fixed_recipient IS NULL))
) STRICT;

CREATE TABLE trees (
    id INTEGER PRIMARY KEY,
    form_id INTEGER NOT NULL REFERENCES forms(id),
    number INTEGER NOT NULL CHECK (number >= 1),
    seed INTEGER NOT NULL DEFAULT (random() & 4294967295) CHECK (seed BETWEEN 0 AND 4294967295),
    flower_limit INTEGER NOT NULL CHECK (flower_limit BETWEEN 1 AND 25),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    frozen_at TEXT,
    UNIQUE (form_id, number)
) STRICT;

CREATE UNIQUE INDEX one_growing_tree_per_form ON trees(form_id) WHERE frozen_at IS NULL;

-- One row is one flower. Both renderers use the same one-based position.
CREATE TABLE feedback (
    id INTEGER PRIMARY KEY,
    tree_id INTEGER NOT NULL REFERENCES trees(id),
    position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 25),
    message TEXT NOT NULL CHECK (length(trim(message, char(9, 10, 11, 12, 13, 32))) > 0),
    sender_name TEXT CHECK (length(trim(sender_name, char(9, 10, 11, 12, 13, 32))) > 0),
    recipient_name TEXT CHECK (length(trim(recipient_name, char(9, 10, 11, 12, 13, 32))) > 0),
    submitted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tree_id, position)
) STRICT;

CREATE VIEW growing_trees AS
SELECT t.id AS tree_id, t.form_id, t.number, t.seed, t.flower_limit, f.public_id, f.recipient_mode,
       (SELECT count(*) + 1 FROM feedback WHERE tree_id = t.id) AS next_position
FROM trees AS t JOIN forms AS f ON f.id = t.form_id
WHERE t.frozen_at IS NULL;

CREATE VIEW flowers AS
SELECT f.public_id, t.number AS tree_number, t.seed, m.position, m.message, m.sender_name,
       coalesce(f.fixed_recipient, m.recipient_name) AS recipient_name, m.submitted_at
FROM feedback AS m
JOIN trees AS t ON t.id = m.tree_id
JOIN forms AS f ON f.id = t.form_id;

CREATE TRIGGER start_first_tree AFTER INSERT ON forms
BEGIN
    INSERT INTO trees (form_id, number, flower_limit)
    VALUES (NEW.id, 1, NEW.default_flower_limit);
END;

-- Retargeting a form would change the recipients of historical flowers.
CREATE TRIGGER keep_form_identity BEFORE UPDATE ON forms
WHEN NEW.public_id <> OLD.public_id
  OR NEW.recipient_mode <> OLD.recipient_mode OR NEW.fixed_recipient IS NOT OLD.fixed_recipient
BEGIN
    SELECT raise(ABORT, 'form links and recipients are fixed');
END;

CREATE TRIGGER validate_flower BEFORE INSERT ON feedback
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
CREATE TRIGGER finish_tree AFTER INSERT ON feedback
WHEN NEW.position = (SELECT flower_limit FROM trees WHERE id = NEW.tree_id)
BEGIN
    UPDATE trees SET frozen_at = NEW.submitted_at WHERE id = NEW.tree_id;
    INSERT INTO trees (form_id, number, flower_limit)
    SELECT t.form_id, t.number + 1, f.default_flower_limit
    FROM trees AS t JOIN forms AS f ON f.id = t.form_id
    WHERE t.id = NEW.tree_id;
END;

CREATE TRIGGER start_empty BEFORE INSERT ON trees
WHEN NEW.frozen_at IS NOT NULL
BEGIN
    SELECT raise(ABORT, 'a new tree cannot be frozen');
END;

CREATE TRIGGER protect_tree BEFORE UPDATE ON trees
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

CREATE TRIGGER keep_tree BEFORE DELETE ON trees
BEGIN
    SELECT raise(ABORT, 'trees cannot be deleted');
END;

CREATE TRIGGER prevent_feedback_update BEFORE UPDATE ON feedback
BEGIN
    SELECT raise(ABORT, 'feedback is append-only');
END;

CREATE TRIGGER prevent_feedback_delete BEFORE DELETE ON feedback
BEGIN
    SELECT raise(ABORT, 'feedback is append-only');
END;

PRAGMA user_version = 1;
COMMIT;
