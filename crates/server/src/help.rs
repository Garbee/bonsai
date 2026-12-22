use crate::{BACKGROUNDS, DEFAULT_ADDRESS, DEFAULT_DATABASE_PATH, DEFAULT_LIMIT, Error, HOLDERS};

const SERVE: &str = "serve [ADDRESS]";
const CREATE: &str = "create-tree TITLE [LIMIT] [OPTIONS]";
const SHOW: &str = "show-tree TREE_ID";
const ROTATE: &str = "rotate-tree-key TREE_ID";
const HELP: &str = "help [COMMAND]";
const TREE_ID: &str = "The 32 characters after ?tree= in the public link.";
const CREATE_EXAMPLE: &str =
    r#"./server create-tree "Gratitude Tree" 10 --background blossom --holder terracotta"#;
const SERVE_EXAMPLE: &str = "./server serve 127.0.0.1:8080";

fn appearance() -> String {
    format!(
        "  --background NAME   {} (default), {}\n  --holder NAME       {} (default), {}",
        BACKGROUNDS[0],
        BACKGROUNDS[1..].join(", "),
        HOLDERS[0],
        HOLDERS[1..].join(", ")
    )
}

pub fn overview() {
    let appearance = appearance();
    println!(
        r#"Run the Bonsai web app and manage feedback trees.

usage: server [COMMAND]
  Run server without a command to initialize the SQLite database and exit.

Commands
  {SERVE:<37}Start the web app and serve the API.
  {CREATE:<37}Print a new tree's public path and private key.
  {SHOW:<37}Print the first tree as JSON, or null if missing.
  {ROTATE:<37}Replace the private key (alias rotate-key).
  {HELP:<37}Show help. You can also use -h or --help.

Arguments
  ADDRESS   Host and port to listen on (default {DEFAULT_ADDRESS}).
  TITLE     Tree name, 1 to 32 characters. Quote names with spaces.
  LIMIT     Number of flowers per tree, 1 to 25 (default {DEFAULT_LIMIT}).
  TREE_ID   {TREE_ID}

Tree appearance
{appearance}

Examples
  {CREATE_EXAMPLE}
  {SERVE_EXAMPLE}

Environment
  BONSAI_DATABASE_PATH
    SQLite file (default {DEFAULT_DATABASE_PATH} in the working directory).
  BONSAI_ALLOW_PUBLIC_TREE_CREATION
    Set to "true" to let anyone create trees in the web app. Off by default.
    Each IP address can create one tree every 5 minutes.
  BONSAI_TRUST_PROXY
    Set to "true" behind a reverse proxy to take each client's address from
    the last X-Forwarded-For entry. Off by default."#
    );
}

fn command(name: &str) -> Result<(&'static str, String), Error> {
    Ok(match name {
        "serve" => (
            SERVE,
            format!(
                "Start the Bonsai web app. ADDRESS is a host and port (default {DEFAULT_ADDRESS}).
Use the same BONSAI_DATABASE_PATH as the tree commands.
Set BONSAI_ALLOW_PUBLIC_TREE_CREATION=true to let anyone create trees.

Example
  {SERVE_EXAMPLE}"
            ),
        ),
        "create-tree" => (
            CREATE,
            format!(
                "Choose a TITLE of 1 to 32 characters. Quote names with spaces.
Choose a LIMIT of 1 to 25 flowers per tree (default {DEFAULT_LIMIT}).
When a tree fills up, the next one uses the same link, key and appearance.

Options
{appearance}

Append the public path on the first line to your server URL for readers.
Save the private access key on the second line. Contributors need it to
leave messages, and the server only stores its hash.

Example
  {CREATE_EXAMPLE}",
                appearance = appearance()
            ),
        ),
        "show-tree" => (
            SHOW,
            format!(
                "Print the first tree and its messages as JSON, or null if missing.

  TREE_ID   {TREE_ID}"
            ),
        ),
        "rotate-tree-key" | "rotate-key" => (
            ROTATE,
            format!(
                "Replace the private access key for all trees under this link.
The old key stops working immediately. Save the new key when it prints.

  TREE_ID   {TREE_ID}

You can also run server rotate-key TREE_ID."
            ),
        ),
        "help" => (
            HELP,
            "Run 'server help' for an overview or 'server help serve' for an example.".into(),
        ),
        _ => {
            return Err(format!(
                "unknown command {name:?}\nusage: server [COMMAND]\nRun 'server --help' to see all commands."
            )
            .into());
        }
    })
}

pub fn show(name: &str) -> Result<(), Error> {
    let (syntax, details) = command(name)?;
    println!("usage: server {syntax}\n\n{details}");
    Ok(())
}

pub fn usage_error(name: &str) -> Error {
    match command(name) {
        Ok((syntax, _)) => {
            format!("usage: server {syntax}\nRun 'server {name} --help' for details.").into()
        }
        Err(error) => error,
    }
}
