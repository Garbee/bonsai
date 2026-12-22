use std::{
    env,
    fmt::Display,
    io,
    path::{Path, PathBuf},
    sync::LazyLock,
    time::Duration,
};

use axum::{
    Router,
    body::to_bytes,
    extract::{Path as Params, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, Uri, header},
    middleware,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::{Value, json};
use tokio::{net::TcpListener, sync::broadcast, task::spawn_blocking, time::timeout};

use crate::{
    DEFAULT_BACKGROUND, DEFAULT_HOLDER, DEFAULT_LIMIT, KEY_BYTES, NewTree, messages::Message,
    read_tree, read_trees,
};

#[derive(Clone)]
struct App {
    database: PathBuf,
    allow_public_tree_creation: bool,
    changes: broadcast::Sender<String>,
}

#[tokio::main(flavor = "current_thread")]
pub async fn serve(path: &Path, address: &str) -> io::Result<()> {
    let state = App {
        database: path.to_owned(),
        changes: broadcast::Sender::new(128),
        allow_public_tree_creation: env::var("BONSAI_ALLOW_PUBLIC_TREE_CREATION").as_deref()
            == Ok("true"),
    };
    let app = Router::new()
        .route("/api/config", get(config))
        .route("/assets.js", get(asset_manifest))
        .route(
            "/api/trees",
            post(create_tree).get(|| async { StatusCode::NOT_FOUND }),
        )
        .route("/api/trees/{id}", get(first_tree))
        .route("/api/trees/{id}/{number}", get(show_tree))
        .route("/api/trees/{id}/sync/{first}", get(sync_trees))
        .route("/api/trees/{id}/messages", post(add_message))
        .fallback(get(asset))
        .layer(middleware::map_response(
            |mut response: Response| async move {
                response
                    .headers_mut()
                    .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
                response
            },
        ))
        .with_state(state);

    let listener = TcpListener::bind(address).await?;
    println!("Bonsai at http://{}/", listener.local_addr()?);
    axum::serve(listener, app).await
}

macro_rules! asset {
    ($file:literal, $mime:literal) => {
        (
            concat!("/", $file),
            $mime,
            include_bytes!(concat!("../../../web/", $file)).as_slice(),
        )
    };
}

const ASSETS: &[(&str, &str, &[u8])] = &[
    asset!("index.html", "text/html; charset=utf-8"),
    asset!("style.css", "text/css"),
    asset!("bonsai.js", "text/javascript"),
    asset!("holders.js", "text/javascript"),
    asset!("draw.js", "text/javascript"),
    asset!("model.js", "text/javascript"),
    asset!("view.js", "text/javascript"),
    asset!("garden.js", "text/javascript"),
    asset!("sync.js", "text/javascript"),
    asset!("tree.js", "text/javascript"),
    asset!("sw.js", "text/javascript"),
    asset!("flower.svg", "image/svg+xml"),
    asset!("mark.svg", "image/svg+xml"),
    asset!("landscape.webp", "image/webp"),
    asset!("blossom.webp", "image/webp"),
    asset!("moonrise.webp", "image/webp"),
    asset!("noel.webp", "image/webp"),
    asset!("evergreen.webp", "image/webp"),
    asset!("starlight.webp", "image/webp"),
];

// The worker and its offline cache change together on any asset edit.
async fn asset_manifest() -> impl IntoResponse {
    static MANIFEST: LazyLock<String> = LazyLock::new(|| {
        let mut hash = blake3::Hasher::new();
        let mut paths = Vec::new();
        for &(path, _, bytes) in ASSETS {
            hash.update(path.as_bytes()).update(bytes);
            if path != "/sw.js" {
                paths.push(path);
            }
        }
        format!(
            "const cacheName = 'bonsai-assets-{}';\nconst assets = {};",
            hash.finalize(),
            json!(paths)
        )
    });
    (
        [(header::CONTENT_TYPE, "text/javascript")],
        MANIFEST.as_str(),
    )
}

async fn asset(uri: Uri) -> Result<impl IntoResponse, StatusCode> {
    let path = match uri.path() {
        "/" => "/index.html",
        path => path,
    };
    let &(_, mime, bytes) = ASSETS
        .iter()
        .find(|(name, _, _)| *name == path)
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(([(header::CONTENT_TYPE, mime)], bytes))
}

async fn config(State(app): State<App>) -> impl IntoResponse {
    let config = json!({ "allowPublicTreeCreation": app.allow_public_tree_creation });
    (
        [(header::CONTENT_TYPE, "application/json")],
        config.to_string(),
    )
}

fn valid_id(id: &str) -> bool {
    id.len() == 32 && id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

async fn first_tree(
    app: State<App>,
    Params(id): Params<String>,
) -> Result<impl IntoResponse, StatusCode> {
    show_tree(app, Params((id, 1))).await
}

async fn show_tree(
    State(app): State<App>,
    Params((id, number)): Params<(String, u32)>,
) -> Result<impl IntoResponse, StatusCode> {
    if !valid_id(&id) || number == 0 {
        return Err(StatusCode::NOT_FOUND);
    }

    let tree = spawn_blocking(move || read_tree(&app.database, &id, number))
        .await
        .map_err(internal_error)?
        .map_err(internal_error)?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(([(header::CONTENT_TYPE, "application/json")], tree))
}

async fn sync_trees(
    State(app): State<App>,
    Params((id, first)): Params<(String, u32)>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    if !valid_id(&id) || first == 0 {
        return Err(StatusCode::NOT_FOUND);
    }

    // Subscribe before reading so a commit between the read and the wait
    // can't be missed. Notifications carry no messages or credentials.
    let mut changes = app.changes.subscribe();
    let known = headers.get(header::IF_NONE_MATCH);
    let (mut tag, mut body) = sync_page(&app.database, &id, first).await?;
    if known.is_some_and(|v| v == &tag) {
        // Ignore other links. A lagged receiver also wakes to recheck
        // SQLite. The deadline picks up writes from other processes.
        let _ = timeout(Duration::from_secs(25), async {
            while let Ok(changed) = changes.recv().await {
                if changed == id {
                    break;
                }
            }
        })
        .await;
        (tag, body) = sync_page(&app.database, &id, first).await?;
        if known.is_some_and(|v| v == &tag) {
            return Ok((StatusCode::NOT_MODIFIED, [(header::ETAG, tag)]).into_response());
        }
    }
    Ok((
        [
            (header::CONTENT_TYPE, "application/json"),
            (header::ETAG, &tag),
        ],
        body,
    )
        .into_response())
}

async fn sync_page(path: &Path, id: &str, first: u32) -> Result<(String, String), StatusCode> {
    const PAGE_SIZE: u32 = 16;
    let path = path.to_owned();
    let id = id.to_owned();
    let trees = spawn_blocking(move || read_trees(&path, &id, first, PAGE_SIZE))
        .await
        .map_err(internal_error)?
        .map_err(internal_error)?;
    if trees.is_empty() {
        return Err(StatusCode::NOT_FOUND);
    }
    let body = format!("[{}]", trees.join(","));
    let tag = format!("\"{}\"", blake3::hash(body.as_bytes()));
    Ok((tag, body))
}

async fn create_tree(
    State(app): State<App>,
    request: Request,
) -> Result<impl IntoResponse, StatusCode> {
    if !app.allow_public_tree_creation {
        return Err(StatusCode::FORBIDDEN);
    }

    let tree = parse_tree(request).await.ok_or(StatusCode::BAD_REQUEST)?;
    let created = spawn_blocking(move || tree.create(&app.database))
        .await
        .map_err(internal_error)?
        .map_err(internal_error)?;
    Ok((
        StatusCode::CREATED,
        [(header::LOCATION, created.link)],
        [(header::CONTENT_TYPE, "application/json")],
        json!({ "accessKey": created.access_key }).to_string(),
    ))
}

async fn add_message(
    State(app): State<App>,
    Params(id): Params<String>,
    request: Request,
) -> Result<impl IntoResponse, StatusCode> {
    if !valid_id(&id) {
        return Err(StatusCode::NOT_FOUND);
    }
    let key = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split_once(' '))
        .filter(|(scheme, _)| scheme.eq_ignore_ascii_case("Bearer"))
        .map(|(_, key)| key)
        .filter(|key| key.len() == 2 * KEY_BYTES && key.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or(StatusCode::FORBIDDEN)?;
    let hash = blake3::hash(key.as_bytes());
    let message = parse_message(request)
        .await
        .ok_or(StatusCode::BAD_REQUEST)?;
    let tree = spawn_blocking(move || {
        let tree = message.submit(&app.database, &id, hash)?;
        if tree.is_some() {
            let _ = app.changes.send(id);
        }
        Ok::<_, crate::Error>(tree)
    })
    .await
    .map_err(internal_error)?
    .map_err(internal_error)?
    .ok_or(StatusCode::FORBIDDEN)?;
    Ok((
        StatusCode::CREATED,
        [(header::CONTENT_TYPE, "application/json")],
        tree,
    ))
}

async fn parse_json(request: Request, limit: usize) -> Option<Value> {
    let content_type = request.headers().get(header::CONTENT_TYPE)?.to_str().ok()?;
    if !content_type
        .split(';')
        .next()?
        .trim()
        .eq_ignore_ascii_case("application/json")
    {
        return None;
    }

    // Bound the incoming UTF-8 bytes as well as the decoded UTF-16 units.
    let bytes = to_bytes(request.into_body(), 3 * limit).await.ok()?;
    let body = str::from_utf8(&bytes).ok()?;
    if body.encode_utf16().count() > limit {
        return None;
    }
    serde_json::from_str(body).ok()
}

async fn parse_message(request: Request) -> Option<Message> {
    // Leave room for JSON escaping of the message and sender.
    let value = parse_json(request, 8192).await?;
    let text = value.get("text")?.as_str()?.trim();
    let sender = match value.get("sender") {
        None => "",
        Some(name) => name.as_str()?.trim(),
    };
    if text.is_empty()
        || text.contains('\0')
        || text.encode_utf16().count() > 1000
        || sender.contains('\0')
        || sender.encode_utf16().count() > 60
    {
        return None;
    }
    Some(Message {
        text: text.to_owned(),
        sender: (!sender.is_empty()).then(|| sender.to_owned()),
    })
}

async fn parse_tree(request: Request) -> Option<NewTree> {
    let value = parse_json(request, 1024).await?;
    let title = value.get("title")?.as_str()?;
    let limit = match value.get("limit") {
        None => DEFAULT_LIMIT,
        Some(number) => {
            let limit = number.as_f64()?;
            if limit.fract() != 0.0 {
                return None;
            }
            limit as u8
        }
    };
    let background = match value.get("background") {
        None => DEFAULT_BACKGROUND,
        Some(name) => name.as_str()?,
    };
    let holder = match value.get("holder") {
        None => DEFAULT_HOLDER,
        Some(name) => name.as_str()?,
    };
    NewTree::new(title, limit, background, holder).ok()
}

fn internal_error(error: impl Display) -> StatusCode {
    eprintln!("{error}");
    StatusCode::INTERNAL_SERVER_ERROR
}
