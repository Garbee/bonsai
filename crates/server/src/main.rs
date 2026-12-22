mod http;

use std::{env, fs, path::Path, path::PathBuf, process::ExitCode};

use rusqlite::{Connection, MAIN_DB, OpenFlags, OptionalExtension};

type Error = Box<dyn std::error::Error + Send + Sync>;

const DEFAULT_LIMIT: u8 = 25;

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

fn run(path: &Path, args: &[String]) -> Result<(), Error> {
    match args {
        [] => {
            open_database(path)?;
            println!("Database ready at {}", path.display());
        }
        [command, address @ ..] if command == "serve" && address.len() <= 1 => {
            let address = address.first().map_or("127.0.0.1:5173", String::as_str);
            http::serve(path, address)?;
        }
        [command, title, limit @ ..] if command == "create-tree" && limit.len() <= 1 => {
            let limit = match limit.first() {
                Some(value) => value
                    .parse()
                    .map_err(|_| "expected a flower limit of 1 to 25")?,
                None => DEFAULT_LIMIT,
            };
            let tree = NewTree::new(title.trim(), limit)?;
            println!("{}", tree.create(path)?);
        }
        [command, id] if command == "show-tree" => {
            let tree = read_tree(path, id)?;
            println!("{}", tree.as_deref().unwrap_or("null"));
        }
        _ => {
            return Err(
                "usage: server [serve [ADDRESS] | create-tree TITLE [LIMIT] | show-tree PUBLIC_ID]"
                    .into(),
            );
        }
    }
    Ok(())
}

struct NewTree {
    title: String,
    limit: u8,
}

impl NewTree {
    fn new(title: &str, limit: u8) -> Result<Self, &'static str> {
        if title.trim().is_empty() || title.contains('\0') || title.encode_utf16().count() > 32 {
            return Err("expected a tree name of 1 to 32 characters");
        }
        if !(1..=25).contains(&limit) {
            return Err("expected a flower limit of 1 to 25");
        }
        Ok(Self {
            title: title.trim().to_owned(),
            limit,
        })
    }

    fn create(self, path: &Path) -> Result<String, Error> {
        // The start_first_tree trigger creates tree 1 in the same statement.
        let public_id: String = open_database(path)?.query_row(
            "INSERT INTO forms (title, recipient_mode, default_flower_limit)
             VALUES (?1, 'open', ?2) RETURNING public_id",
            (self.title, self.limit),
            |row| row.get(0),
        )?;
        Ok(format!("/?tree={public_id}"))
    }
}

fn read_tree(path: &Path, id: &str) -> Result<Option<String>, Error> {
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

fn open_database(path: &Path) -> Result<Connection, Error> {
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
