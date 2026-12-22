use std::{env, error::Error, fs, path::Path, path::PathBuf, process::ExitCode};

use rusqlite::{Connection, MAIN_DB};

fn main() -> ExitCode {
    let path = env::var_os("BONSAI_DATABASE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("data/bonsai.sqlite"));

    match open_database(&path) {
        Ok(_) => {
            println!("Database ready at {}", path.display());
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!(
                "Failed to initialize database at {}: {error}",
                path.display()
            );
            ExitCode::FAILURE
        }
    }
}

fn open_database(path: &Path) -> Result<Connection, Box<dyn Error>> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let db = Connection::open(path)?;
    if db.path().is_none_or(str::is_empty) || db.is_readonly(MAIN_DB)? {
        return Err("expected a writable SQLite file".into());
    }

    db.execute(
        "CREATE TABLE IF NOT EXISTS feedback (
            id INTEGER PRIMARY KEY,
            message TEXT NOT NULL
        ) STRICT",
        [],
    )?;
    Ok(db)
}
