use rusqlite::{Connection, Error, ErrorCode, Result, named_params};

fn database() -> Result<Connection> {
    let db = Connection::open_in_memory()?;
    db.execute_batch(include_str!("../sql/trees.sql"))?;
    db.execute_batch(include_str!("../sql/schema.sql"))?;
    Ok(db)
}

fn submit(
    db: &Connection,
    form: &str,
    message: &str,
    recipient: Option<&str>,
) -> Result<(i64, i64)> {
    db.query_row(
        include_str!("../sql/submit_feedback.sql"),
        named_params! {
            ":public_id": form,
            ":message": message,
            ":sender_name": None::<&str>,
            ":recipient_name": recipient,
        },
        |row| Ok((row.get("tree_id")?, row.get("position")?)),
    )
}

fn rejected<T: std::fmt::Debug>(result: Result<T>) {
    let error = result.unwrap_err();
    assert_eq!(
        error.sqlite_error_code(),
        Some(ErrorCode::ConstraintViolation),
        "{error}"
    );
}

#[test]
fn recipients_belong_to_the_form_or_to_each_message() -> Result<()> {
    let db = database()?;
    for (mode, recipient) in [
        ("person", None),
        ("group", Some(" ")),
        ("open", Some("Alex")),
        ("unknown", None),
    ] {
        rejected(db.execute(
            "INSERT INTO forms (title, recipient_mode, fixed_recipient) VALUES ('Test', ?1, ?2)",
            (mode, recipient),
        ));
    }
    db.execute_batch(
        "INSERT INTO forms (public_id, title, recipient_mode, fixed_recipient) VALUES
            ('person', 'Farewell', 'person', 'Alex'),
            ('group', 'Retrospective', 'group', 'Design'),
            ('open', 'Shout-outs', 'open', NULL);",
    )?;
    rejected(submit(&db, "person", "Hi", Some("Pat")));
    rejected(submit(&db, "group", "Hi", Some("Pat")));
    rejected(submit(&db, "open", "Hi", None));
    rejected(submit(&db, "open", "Hi", Some("  ")));
    rejected(submit(&db, "group", " \t\n", None));
    assert!(matches!(
        submit(&db, "missing", "Hi", None),
        Err(Error::QueryReturnedNoRows)
    ));

    for (form, recipient, expected) in [
        ("person", None, "Alex"),
        ("group", None, "Design"),
        ("open", Some("Pat"), "Pat"),
        ("open", Some("Sam"), "Sam"),
    ] {
        let (_, position) = submit(&db, form, "Thank you!", recipient)?;
        let name: String = db.query_row(
            "SELECT recipient_name FROM flowers WHERE public_id = ?1 AND position = ?2",
            (form, position),
            |row| row.get(0),
        )?;
        assert_eq!(name, expected);
    }
    Ok(())
}

#[test]
fn the_seed_belongs_to_the_tree_even_before_the_first_message() -> Result<()> {
    let db = database()?;
    db.execute_batch(
        "INSERT INTO forms (public_id, title, recipient_mode, default_flower_limit)
         VALUES ('notes', 'Notes', 'open', 1);",
    )?;
    let seed: u32 = db.query_row("SELECT seed FROM growing_trees", [], |row| row.get(0))?;
    rejected(db.execute("UPDATE trees SET seed = 4294967295 - seed", []));
    submit(&db, "notes", "Thanks!", Some("Pat"))?;
    let saved: u32 = db.query_row("SELECT seed FROM flowers", [], |row| row.get(0))?;
    assert_eq!(saved, seed);
    let _: u32 = db.query_row(
        "SELECT seed FROM growing_trees WHERE number = 2",
        [],
        |row| row.get(0),
    )?;
    Ok(())
}

#[test]
fn message_limit_counts_utf16_units_before_assigning_a_flower() -> Result<()> {
    let db = database()?;
    db.execute_batch(
        "INSERT INTO forms (public_id, title, recipient_mode, fixed_recipient)
         VALUES ('team', 'Thanks', 'group', 'Team');",
    )?;
    let insert = "INSERT INTO feedback (tree_id, position, message)
                  SELECT tree_id, next_position, ?1 FROM growing_trees";
    rejected(db.execute(insert, ["a".repeat(301)]));
    rejected(db.execute(insert, [format!("{}🌸", "a".repeat(299))]));
    rejected(db.execute(insert, [format!("a\0{}", "b".repeat(300))]));
    assert_eq!(submit(&db, "team", &"春".repeat(300), None)?.1, 1);
    assert_eq!(submit(&db, "team", &"🌸".repeat(150), None)?.1, 2);
    Ok(())
}

#[test]
fn direct_writes_cannot_skip_positions_or_rewrite_history() -> Result<()> {
    let db = database()?;
    db.execute_batch(
        "INSERT INTO forms (public_id, title, recipient_mode, fixed_recipient)
         VALUES ('team', 'Thanks', 'group', 'Team');",
    )?;
    let (tree, _) = submit(&db, "team", "First", None)?;
    rejected(db.execute(
        "INSERT INTO feedback (tree_id, position, message) VALUES (?1, 3, 'Skipped')",
        [tree],
    ));
    rejected(db.execute(
        "INSERT OR REPLACE INTO feedback (id, tree_id, position, message)
         SELECT id, tree_id, 2, 'Changed' FROM feedback WHERE tree_id = ?1",
        [tree],
    ));
    rejected(db.execute("UPDATE forms SET fixed_recipient = 'Other team'", []));
    rejected(db.execute("UPDATE trees SET flower_limit = 2", []));
    rejected(db.execute("UPDATE trees SET frozen_at = CURRENT_TIMESTAMP", []));
    rejected(db.execute(
        "INSERT INTO trees (form_id, number, flower_limit) SELECT id, 2, 25 FROM forms",
        [],
    ));
    assert_eq!(submit(&db, "team", "Next", None)?, (tree, 2));
    Ok(())
}

#[test]
fn tenth_flower_freezes_the_tree_before_the_eleventh_arrives() -> Result<()> {
    let db = database()?;
    db.execute_batch(
        "INSERT INTO forms (public_id, title, recipient_mode, fixed_recipient, default_flower_limit)
         VALUES ('team', 'Thanks', 'group', 'Team', 10);",
    )?;
    let (first, _) = submit(&db, "team", "First", None)?;
    for position in 2..=10 {
        assert_eq!(submit(&db, "team", "Thanks", None)?, (first, position));
    }

    let second: i64 = db.query_row(
        "SELECT tree_id FROM growing_trees WHERE number = 2 AND next_position = 1",
        [],
        |row| row.get(0),
    )?;
    assert_ne!(first, second);
    rejected(db.execute("UPDATE trees SET frozen_at = NULL WHERE id = ?1", [first]));
    rejected(db.execute("DELETE FROM feedback WHERE tree_id = ?1", [first]));
    rejected(db.execute(
        "UPDATE feedback SET message = 'changed' WHERE tree_id = ?1",
        [first],
    ));
    rejected(db.execute(
        "INSERT INTO feedback (tree_id, position, message) VALUES (?1, 11, 'late')",
        [first],
    ));
    assert_eq!(submit(&db, "team", "Eleventh", None)?, (second, 1));
    Ok(())
}

#[test]
fn capacities_are_bounded_and_specific_to_each_tree() -> Result<()> {
    let db = database()?;
    for limit in [0, 26] {
        rejected(db.execute(
            "INSERT INTO forms (title, recipient_mode, default_flower_limit) VALUES ('Notes', 'open', ?1)",
            [limit],
        ));
    }
    db.execute_batch(
        "INSERT INTO forms (public_id, title, recipient_mode) VALUES ('notes', 'Notes', 'open');
         UPDATE forms SET default_flower_limit = 1;",
    )?;
    for position in 1..=25 {
        assert_eq!(submit(&db, "notes", "Hello", Some("Pat"))?.1, position);
    }
    assert_eq!(submit(&db, "notes", "Hello", Some("Sam"))?.1, 1);
    let number: i64 = db.query_row("SELECT number FROM growing_trees", [], |row| row.get(0))?;
    assert_eq!(number, 3);
    Ok(())
}

#[test]
fn failed_rollover_leaves_the_last_position_available() -> Result<()> {
    let db = database()?;
    db.execute_batch(
        "INSERT INTO forms (public_id, title, recipient_mode) VALUES ('notes', 'Notes', 'open');
         UPDATE trees SET flower_limit = 1;
         CREATE TRIGGER fail_rollover BEFORE INSERT ON trees
         BEGIN SELECT raise(ABORT, 'simulated failure'); END;",
    )?;
    rejected(submit(&db, "notes", "Hello", Some("Pat")));
    db.execute_batch("DROP TRIGGER fail_rollover")?;
    let number: i64 = db.query_row("SELECT number FROM growing_trees", [], |row| row.get(0))?;
    assert_eq!(number, 1);
    assert_eq!(submit(&db, "notes", "Retry", Some("Pat"))?.1, 1);
    Ok(())
}
