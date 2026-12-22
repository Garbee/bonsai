CREATE TABLE IF NOT EXISTS forms (
    id INTEGER PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(16)))) CHECK (length(public_id) > 0),
    title TEXT NOT NULL CHECK (length(trim(title, char(9, 10, 11, 12, 13, 32))) > 0),
    recipient_mode TEXT NOT NULL CHECK (recipient_mode IN ('person', 'group', 'open')),
    fixed_recipient TEXT CHECK (length(trim(fixed_recipient, char(9, 10, 11, 12, 13, 32))) > 0),
    default_flower_limit INTEGER NOT NULL DEFAULT 25 CHECK (default_flower_limit BETWEEN 1 AND 25),
    background TEXT NOT NULL DEFAULT 'valley'
        CHECK (background IN ('valley', 'blossom', 'moonrise', 'noel', 'evergreen', 'starlight')),
    holder TEXT NOT NULL DEFAULT 'jade'
        CHECK (holder IN ('jade', 'terracotta', 'porcelain', 'cranberry', 'holly', 'frost')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK ((recipient_mode = 'open') = (fixed_recipient IS NULL))
) STRICT;

-- Older forms stay read-only until the operator issues a key.
CREATE TABLE IF NOT EXISTS form_keys (
    form_id INTEGER PRIMARY KEY REFERENCES forms(id),
    key_hash BLOB NOT NULL CHECK (length(key_hash) = 32)
) STRICT;

CREATE TABLE IF NOT EXISTS trees (
    id INTEGER PRIMARY KEY,
    form_id INTEGER NOT NULL REFERENCES forms(id),
    number INTEGER NOT NULL CHECK (number >= 1),
    seed INTEGER NOT NULL DEFAULT (random() & 4294967295) CHECK (seed BETWEEN 0 AND 4294967295),
    flower_limit INTEGER NOT NULL CHECK (flower_limit BETWEEN 1 AND 25),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    frozen_at TEXT,
    UNIQUE (form_id, number)
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS one_growing_tree_per_form ON trees(form_id) WHERE frozen_at IS NULL;

CREATE TRIGGER IF NOT EXISTS start_first_tree AFTER INSERT ON forms
BEGIN
    INSERT INTO trees (form_id, number, flower_limit)
    VALUES (NEW.id, 1, NEW.default_flower_limit);
END;

-- Retargeting a form would change the recipients of historical flowers.
CREATE TRIGGER IF NOT EXISTS keep_form_identity BEFORE UPDATE ON forms
WHEN NEW.public_id <> OLD.public_id
  OR NEW.recipient_mode <> OLD.recipient_mode OR NEW.fixed_recipient IS NOT OLD.fixed_recipient
BEGIN
    SELECT raise(ABORT, 'form links and recipients are fixed');
END;

CREATE TRIGGER IF NOT EXISTS start_empty BEFORE INSERT ON trees
WHEN NEW.frozen_at IS NOT NULL
BEGIN
    SELECT raise(ABORT, 'a new tree cannot be frozen');
END;

CREATE TRIGGER IF NOT EXISTS keep_tree BEFORE DELETE ON trees
BEGIN
    SELECT raise(ABORT, 'trees cannot be deleted');
END;
