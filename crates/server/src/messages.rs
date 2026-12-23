use std::path::Path;

use rusqlite::{Connection, OpenFlags, OptionalExtension, TransactionBehavior, named_params};

use crate::{Error, writable_database};

// Read a contiguous page in a single SQLite snapshot, including any rollover.
// Leave out the flowers after the last position.
pub fn snapshots(
    db: &Connection,
    id: &str,
    first: u32,
    limit: u32,
    last: u8,
) -> rusqlite::Result<Vec<String>> {
    // Pre-key databases may have an unrelated, private starter feedback table.
    let feedback = if db.table_exists(None, "form_keys")? {
        &format!(
            "'writable', json(iif(EXISTS (SELECT 1 FROM form_keys WHERE form_id = f.id), 'true', 'false')),
             'messages', json((
                 SELECT json_group_array(json_object(
                     'text', message, 'sender', coalesce(sender_name, 'Anonymous')
                 ) ORDER BY position)
                 FROM feedback WHERE tree_id = t.id AND position <= {last}
             ))"
        )
    } else {
        "'writable', json('false'), 'messages', json_array()"
    };
    // A server can read and accept messages before an operator runs the initializer.
    let appearance = if db.column_exists(None, "forms", "background")? {
        "'background', f.background, 'holder', f.holder"
    } else {
        "'background', 'valley', 'holder', 'jade'"
    };
    db.prepare(&format!(
        "SELECT json_object(
             'id', f.public_id, 'title', f.title, 'seed', t.seed,
             'limit', t.flower_limit, 'number', t.number,
             {appearance}, {feedback}
         )
         FROM forms f JOIN trees t ON t.form_id = f.id
         WHERE f.public_id = ?1 AND t.number >= ?2 AND t.number < ?2 + ?3
         ORDER BY t.number"
    ))?
    .query_map((id, first, limit), |row| row.get(0))?
    .collect()
}

pub struct Message {
    pub text: String,
    pub sender: Option<String>,
}

pub enum Outcome {
    // The tree as of this message.
    Posted(String),
    // The access key doesn't open this link.
    Refused,
    // An earlier message with different text or sender used the same key.
    Conflict,
}

impl Message {
    pub fn submit(
        self,
        path: &Path,
        id: &str,
        hash: blake3::Hash,
        submission: Option<blake3::Hash>,
    ) -> Result<Outcome, Error> {
        if !path.try_exists()? {
            return Ok(Outcome::Refused);
        }
        let mut db = writable_database(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        if !db.table_exists(None, "form_keys")? {
            return Ok(Outcome::Refused);
        }

        // Serialize the key check with rotation, position assignment and rollover.
        // Two attempts at the same submission can't both find it missing.
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let form = tx
            .query_row(
                "SELECT k.key_hash, t.number, CASE WHEN f.recipient_mode = 'open' THEN f.title END, f.id
                 FROM forms f JOIN form_keys k ON k.form_id = f.id JOIN trees t ON t.form_id = f.id
                 WHERE f.public_id = ?1 AND t.frozen_at IS NULL",
                [id],
                |row| {
                    Ok((
                        row.get::<_, [u8; 32]>(0)?,
                        row.get(1)?,
                        row.get::<_, Option<String>>(2)?,
                        row.get::<_, i64>(3)?,
                    ))
                },
            )
            .optional()?;
        let Some((expected, number, recipient, form)) = form else {
            return Ok(Outcome::Refused);
        };
        if hash != expected {
            return Ok(Outcome::Refused);
        }

        if let Some(key) = submission {
            // The server accepts messages before an operator runs the initializer.
            tx.execute_batch(include_str!("../sql/submissions.sql"))?;
            let earlier = tx
                .query_row(
                    "SELECT t.number, m.position, m.message, m.sender_name
                     FROM submissions s JOIN feedback m ON m.id = s.feedback_id
                     JOIN trees t ON t.id = m.tree_id
                     WHERE s.form_id = ?1 AND s.key_hash = ?2",
                    (form, key.as_bytes()),
                    |row| {
                        let message = Message {
                            text: row.get(2)?,
                            sender: row.get(3)?,
                        };
                        Ok((row.get(0)?, row.get(1)?, message))
                    },
                )
                .optional()?;
            if let Some((number, position, message)) = earlier {
                if message.text != self.text || message.sender != self.sender {
                    return Ok(Outcome::Conflict);
                }
                return Ok(Outcome::Posted(tree_as_of(&tx, id, number, position)?));
            }
        }

        let (feedback, position): (i64, u8) = tx.query_row(
            include_str!("../sql/submit_feedback.sql"),
            named_params! {
                ":public_id": id,
                ":message": self.text,
                ":sender_name": self.sender,
                ":recipient_name": recipient,
            },
            |row| Ok((row.get("id")?, row.get("position")?)),
        )?;
        if let Some(key) = submission {
            tx.execute(
                "INSERT INTO submissions (form_id, key_hash, feedback_id) VALUES (?1, ?2, ?3)",
                (form, key.as_bytes(), feedback),
            )?;
        }
        // A final submission returns the completed tree, even after rollover.
        let tree = tree_as_of(&tx, id, number, position)?;
        tx.commit()?;
        Ok(Outcome::Posted(tree))
    }
}

// End with the submitted flower. A retry then gets the original response, and
// the last message is the client's own even if others have posted since.
fn tree_as_of(db: &Connection, id: &str, number: u32, position: u8) -> rusqlite::Result<String> {
    snapshots(db, id, number, 1, position)?
        .pop()
        .ok_or(rusqlite::Error::QueryReturnedNoRows)
}
