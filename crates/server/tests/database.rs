use std::{error::Error, fs, path::Path, process::Command};

use rusqlite::Connection;

#[test]
fn feedback_survives_restart() -> Result<(), Box<dyn Error>> {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("bonsai-{}", std::process::id()));
    fs::create_dir(&dir)?;
    let mut server = Command::new(env!("CARGO_BIN_EXE_server"));
    server.current_dir(&dir).env_remove("BONSAI_DATABASE_PATH");
    fs::create_dir(dir.join("data"))?;
    let path = dir.join("data/bonsai.sqlite");
    let db = Connection::open(&path)?;
    db.execute_batch(
        "CREATE TABLE feedback (id INTEGER PRIMARY KEY, message TEXT NOT NULL) STRICT;",
    )?;
    db.execute("INSERT INTO feedback (message) VALUES (?1)", ["Thank you!"])?;
    drop(db);

    assert!(server.status()?.success());
    assert!(server.status()?.success());
    let db = Connection::open(path)?;
    let message: String =
        db.query_row("SELECT message FROM legacy_feedback", [], |row| row.get(0))?;
    assert_eq!(message, "Thank you!");
    let count: u32 = db.query_row("SELECT count(*) FROM feedback", [], |row| row.get(0))?;
    assert_eq!(count, 0);
    drop(db);
    fs::remove_dir_all(dir)?;
    Ok(())
}

#[test]
fn refuses_an_in_memory_database() {
    let output = Command::new(env!("CARGO_BIN_EXE_server"))
        .env("BONSAI_DATABASE_PATH", ":memory:")
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("writable SQLite file"));
}
