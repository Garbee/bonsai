use std::path::Path;

use rusqlite::{Connection, OpenFlags, OptionalExtension, TransactionBehavior, named_params};

use crate::{Error, writable_database};

// Return one tree at a time, including the flower just added on a final submission.
pub fn snapshot(db: &Connection, id: &str, number: u32) -> rusqlite::Result<String> {
    // A server can read and accept messages before an operator runs the initializer.
    let appearance = if db.column_exists(None, "forms", "background")? {
        "'background', f.background, 'holder', f.holder"
    } else {
        "'background', 'valley', 'holder', 'jade'"
    };
    db.query_row(
        &format!(
            "SELECT json_object(
             'id', f.public_id, 'title', f.title, 'seed', t.seed,
             'limit', t.flower_limit, 'number', t.number,
             {appearance},
             'writable', json(iif(k.form_id IS NULL, 'false', 'true')),
             'messages', json((
                 SELECT json_group_array(json_object(
                     'text', message, 'sender', coalesce(sender_name, 'Anonymous')
                 ) ORDER BY position)
                 FROM feedback WHERE tree_id = t.id
             ))
         )
         FROM forms f JOIN trees t ON t.form_id = f.id
         LEFT JOIN form_keys k ON k.form_id = f.id
         WHERE f.public_id = ?1 AND t.number = ?2"
        ),
        (id, number),
        |row| row.get(0),
    )
}

pub struct Message {
    pub text: String,
    pub sender: Option<String>,
}

impl Message {
    pub fn submit(
        self,
        path: &Path,
        id: &str,
        hash: blake3::Hash,
    ) -> Result<Option<String>, Error> {
        if !path.try_exists()? {
            return Ok(None);
        }
        let mut db = writable_database(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
        if !db.table_exists(None, "form_keys")? {
            return Ok(None);
        }

        // Serialize the key check with rotation, position assignment and rollover.
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let form = tx
            .query_row(
                "SELECT k.key_hash, t.number, CASE WHEN f.recipient_mode = 'open' THEN f.title END
                 FROM forms f JOIN form_keys k ON k.form_id = f.id JOIN trees t ON t.form_id = f.id
                 WHERE f.public_id = ?1 AND t.frozen_at IS NULL",
                [id],
                |row| {
                    Ok((
                        row.get::<_, [u8; 32]>(0)?,
                        row.get(1)?,
                        row.get::<_, Option<String>>(2)?,
                    ))
                },
            )
            .optional()?;
        let Some((expected, number, recipient)) = form else {
            return Ok(None);
        };
        if hash != expected {
            return Ok(None);
        }

        tx.query_row(
            include_str!("../sql/submit_feedback.sql"),
            named_params! {
                ":public_id": id,
                ":message": self.text,
                ":sender_name": self.sender,
                ":recipient_name": recipient,
            },
            |_| Ok(()),
        )?;
        let tree = snapshot(&tx, id, number)?;
        tx.commit()?;
        Ok(Some(tree))
    }
}
