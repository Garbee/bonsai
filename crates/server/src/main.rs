use std::{env, error::Error, fs, path::Path, path::PathBuf, process::ExitCode};

use rusqlite::{Connection, MAIN_DB, OpenFlags, OptionalExtension};

fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    let path = env::var_os("BONSAI_DATABASE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("data/bonsai.sqlite"));

    match run(&path, &args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    }
}

fn run(path: &Path, args: &[String]) -> Result<(), Box<dyn Error>> {
    match args {
        [] => {
            open_database(path)?;
            println!("Database ready at {}", path.display());
        }
        [command, title, limit @ ..] if command == "create-tree" && limit.len() <= 1 => {
            let title = title.trim();
            if title.is_empty() || title.encode_utf16().count() > 32 {
                return Err("expected a tree name of 1 to 32 characters".into());
            }
            let Ok(limit @ 1..=25) = limit.first().map_or("25", String::as_str).parse::<u8>()
            else {
                return Err("expected a flower limit of 1 to 25".into());
            };
            // The start_first_tree trigger creates tree 1 in the same statement.
            let public_id: String = open_database(path)?.query_row(
                "INSERT INTO forms (title, recipient_mode, default_flower_limit)
                 VALUES (?1, 'open', ?2) RETURNING public_id",
                (title, limit),
                |row| row.get(0),
            )?;
            println!("/?tree={public_id}");
        }
        [command, id] if command == "show-tree" => {
            let tree = read_tree(path, id)?;
            println!("{}", tree.as_deref().unwrap_or("null"));
        }
        _ => return Err("usage: server [create-tree TITLE [LIMIT] | show-tree PUBLIC_ID]".into()),
    }
    Ok(())
}

fn read_tree(path: &Path, id: &str) -> Result<Option<String>, Box<dyn Error>> {
    // A public link lookup must not initialize or upgrade the database.
    if !path.try_exists()? {
        return Ok(None);
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    if !db.table_exists(None, "forms")? {
        return Ok(None);
    }
    let tree = db
        .query_row(
            "SELECT json_object('id', public_id, 'title', title, 'seed', seed, 'limit', flower_limit)
             FROM forms JOIN trees ON forms.id = trees.form_id
             WHERE public_id = ?1 AND number = 1",
            [id],
            |row| row.get(0),
        )
        .optional()?;
    Ok(tree)
}

fn open_database(path: &Path) -> Result<Connection, Box<dyn Error>> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let mut db = Connection::open(path)?;
    if db.path().is_none_or(str::is_empty) || db.is_readonly(MAIN_DB)? {
        return Err("expected a writable SQLite file".into());
    }

    db.execute_batch("PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;")?;
    let tx = db.transaction()?;
    tx.execute_batch(include_str!("../sql/trees.sql"))?;
    tx.execute(
        "CREATE TABLE IF NOT EXISTS feedback (
            id INTEGER PRIMARY KEY,
            message TEXT NOT NULL
        ) STRICT",
        [],
    )?;
    tx.commit()?;
    Ok(db)
}
