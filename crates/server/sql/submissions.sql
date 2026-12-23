-- A retry carries the same key as the first attempt, which leads to the
-- flower it already added. Each form has its own keys.
CREATE TABLE IF NOT EXISTS submissions (
    form_id INTEGER NOT NULL REFERENCES forms(id),
    key_hash BLOB NOT NULL CHECK (length(key_hash) = 32),
    feedback_id INTEGER NOT NULL REFERENCES feedback(id),
    PRIMARY KEY (form_id, key_hash)
) STRICT, WITHOUT ROWID;
