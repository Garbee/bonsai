mod help;
mod http;
mod messages;

use std::{env, fs, path::Path, path::PathBuf, process::ExitCode};

use rusqlite::{Connection, MAIN_DB, OpenFlags, OptionalExtension, TransactionBehavior};

type Error = Box<dyn std::error::Error + Send + Sync>;

const DEFAULT_DATABASE_PATH: &str = "data/bonsai.sqlite";
const DEFAULT_ADDRESS: &str = "127.0.0.1:5173";
const DEFAULT_LIMIT: u8 = 25;
const BACKGROUNDS: &[&str] = &[
    "valley",
    "blossom",
    "moonrise",
    "noel",
    "evergreen",
    "starlight",
];
const HOLDERS: &[&str] = &[
    "jade",
    "terracotta",
    "porcelain",
    "cranberry",
    "holly",
    "frost",
];
const DEFAULT_BACKGROUND: &str = BACKGROUNDS[0];
const DEFAULT_HOLDER: &str = HOLDERS[0];
const KEY_BYTES: usize = 20;

fn main() -> ExitCode {
    let args: Vec<_> = env::args().skip(1).collect();
    let path = env::var_os("BONSAI_DATABASE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(DEFAULT_DATABASE_PATH));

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
        [name] if matches!(name.as_str(), "help" | "-h" | "--help") => help::overview(),
        [command, params @ ..] if params.iter().any(|p| matches!(p.as_str(), "-h" | "--help")) => {
            help::show(command)?
        }
        [help, command] if help == "help" => help::show(command)?,
        [command, address @ ..] if command == "serve" && address.len() <= 1 => {
            let address = address.first().map_or(DEFAULT_ADDRESS, String::as_str);
            http::serve(path, address)?;
        }
        [command, title, options @ ..] if command == "create-tree" => {
            let tree = NewTree::from_args(title, options)?.create(path)?;
            println!("{}\nAccess key: {}", tree.link, tree.access_key);
        }
        [command, id] if matches!(command.as_str(), "rotate-tree-key" | "rotate-key") => {
            let db = open_database(path)?;
            println!("Access key: {}", issue_tree_key(&db, id)?);
        }
        [command, id] if command == "show-tree" => {
            let tree = read_tree(path, id, 1)?;
            println!("{}", tree.as_deref().unwrap_or("null"));
        }
        [command, ..] => return Err(help::usage_error(command)),
    }
    Ok(())
}

struct NewTree {
    title: String,
    limit: u8,
    background: String,
    holder: String,
}

struct CreatedTree {
    link: String,
    access_key: String,
}

impl NewTree {
    fn from_args(title: &str, mut args: &[String]) -> Result<Self, Error> {
        let mut limit = DEFAULT_LIMIT;
        if let [value, rest @ ..] = args
            && !value.starts_with("--")
        {
            limit = value
                .parse()
                .map_err(|_| "expected a flower limit of 1 to 25")?;
            args = rest;
        }
        let mut background = None;
        let mut holder = None;
        while let [flag, value, rest @ ..] = args {
            match flag.as_str() {
                "--background" if background.is_none() => background = Some(value.as_str()),
                "--holder" if holder.is_none() => holder = Some(value.as_str()),
                _ => return Err(help::usage_error("create-tree")),
            }
            args = rest;
        }
        if !args.is_empty() {
            return Err(help::usage_error("create-tree"));
        }
        Self::new(
            title.trim(),
            limit,
            background.unwrap_or(DEFAULT_BACKGROUND),
            holder.unwrap_or(DEFAULT_HOLDER),
        )
    }

    fn new(title: &str, limit: u8, background: &str, holder: &str) -> Result<Self, Error> {
        if title.trim().is_empty() || title.contains('\0') || title.encode_utf16().count() > 32 {
            return Err("expected a tree name of 1 to 32 characters".into());
        }
        if !(1..=25).contains(&limit) {
            return Err("expected a flower limit of 1 to 25".into());
        }
        if !BACKGROUNDS.contains(&background) {
            return Err(format!("expected a background of {}", BACKGROUNDS.join(", ")).into());
        }
        if !HOLDERS.contains(&holder) {
            return Err(format!("expected a holder of {}", HOLDERS.join(", ")).into());
        }
        Ok(Self {
            title: title.trim().to_owned(),
            limit,
            background: background.to_owned(),
            holder: holder.to_owned(),
        })
    }

    fn create(self, path: &Path) -> Result<CreatedTree, Error> {
        let mut db = open_database(path)?;
        let tx = db.transaction()?;
        let public_id: String = tx.query_row(
            "INSERT INTO forms (title, recipient_mode, default_flower_limit, background, holder)
             VALUES (?1, 'open', ?2, ?3, ?4) RETURNING public_id",
            (self.title, self.limit, self.background, self.holder),
            |row| row.get(0),
        )?;
        let access_key = issue_tree_key(&tx, &public_id)?;
        tx.commit()?;
        Ok(CreatedTree {
            link: format!("/?tree={public_id}"),
            access_key,
        })
    }
}

// One public tree link identifies a form and all its numbered rollovers.
fn issue_tree_key(db: &Connection, public_id: &str) -> Result<String, Error> {
    let mut bytes = [0u8; KEY_BYTES];
    getrandom::fill(&mut bytes)?;
    let key: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    let hash = blake3::hash(key.as_bytes());
    let changed = db.execute(
        "INSERT INTO form_keys (form_id, key_hash)
         SELECT id, ?2 FROM forms WHERE public_id = ?1
         ON CONFLICT(form_id) DO UPDATE SET key_hash = excluded.key_hash",
        (public_id, hash.as_bytes()),
    )?;
    if changed == 0 {
        return Err("unknown tree".into());
    }
    Ok(key)
}

fn read_tree(path: &Path, id: &str, number: u32) -> Result<Option<String>, Error> {
    // A public link lookup must not initialize or upgrade the database.
    if !path.try_exists()? {
        return Ok(None);
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    if !db.table_exists(None, "forms")? {
        return Ok(None);
    }
    if db.table_exists(None, "form_keys")? {
        return Ok(messages::snapshot(&db, id, number).optional()?);
    }
    // A pre-key database has no shared messages and may still have a starter table.
    let tree = db
        .query_row(
            "SELECT json_object('id', public_id, 'title', title, 'seed', seed, 'limit', flower_limit,
                                'number', number, 'background', ?3, 'holder', ?4,
                                'messages', json_array(), 'writable', json('false'))
             FROM forms JOIN trees ON forms.id = trees.form_id
             WHERE public_id = ?1 AND number = ?2",
            (id, number, DEFAULT_BACKGROUND, DEFAULT_HOLDER),
            |row| row.get(0),
        )
        .optional()?;
    Ok(tree)
}

fn writable_database(path: &Path, flags: OpenFlags) -> Result<Connection, Error> {
    let db = Connection::open_with_flags(path, flags)?;
    if db.path().is_none_or(str::is_empty) || db.is_readonly(MAIN_DB)? {
        return Err("expected a writable SQLite file".into());
    }

    db.execute_batch("PRAGMA foreign_keys = ON; PRAGMA recursive_triggers = ON;")?;
    Ok(db)
}

fn open_database(path: &Path) -> Result<Connection, Error> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut db = writable_database(path, OpenFlags::default())?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    // Starter messages have no form association. Never publish them on a shared tree.
    if tx.table_exists(None, "feedback")? && !tx.column_exists(None, "feedback", "tree_id")? {
        tx.execute_batch("ALTER TABLE feedback RENAME TO legacy_feedback")?;
    }
    // SQLite cannot widen a column's CHECK in place. Keep the old choices
    // until the new columns are populated, without replacing the parent table.
    let version: u32 = tx.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    let expand_choices = version == 0
        && tx.table_exists(None, "forms")?
        && tx.column_exists(None, "forms", "background")?;
    if expand_choices {
        tx.execute_batch(
            "ALTER TABLE forms RENAME COLUMN background TO old_background;
             ALTER TABLE forms RENAME COLUMN holder TO old_holder;",
        )?;
    }
    tx.execute_batch(include_str!("../sql/trees.sql"))?;
    if !tx.column_exists(None, "forms", "background")? {
        tx.execute_batch(
            "ALTER TABLE forms ADD COLUMN background TEXT NOT NULL DEFAULT 'valley'
                 CHECK (background IN ('valley', 'blossom', 'moonrise', 'noel', 'evergreen', 'starlight'));
             ALTER TABLE forms ADD COLUMN holder TEXT NOT NULL DEFAULT 'jade'
                 CHECK (holder IN ('jade', 'terracotta', 'porcelain', 'cranberry', 'holly', 'frost'));",
        )?;
    }
    if expand_choices {
        tx.execute_batch(
            "UPDATE forms SET background = old_background, holder = old_holder;
             ALTER TABLE forms DROP COLUMN old_background;
             ALTER TABLE forms DROP COLUMN old_holder;",
        )?;
    }
    if version == 0 {
        tx.execute_batch("PRAGMA user_version = 1;")?;
    }
    tx.execute_batch(include_str!("../sql/schema.sql"))?;
    tx.commit()?;
    Ok(db)
}
