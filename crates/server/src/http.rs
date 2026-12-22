use std::{
    env,
    fmt::Display,
    io,
    path::{Path, PathBuf},
};

use axum::{
    Router,
    body::to_bytes,
    extract::{Request, State},
    http::{HeaderValue, StatusCode, Uri, header},
    middleware,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde_json::{Value, json};
use tokio::{net::TcpListener, task::spawn_blocking};

use crate::{DEFAULT_LIMIT, NewTree, read_tree};

#[derive(Clone)]
struct App {
    database: PathBuf,
    allow_public_tree_creation: bool,
}

#[tokio::main(flavor = "current_thread")]
pub async fn serve(path: &Path, address: &str) -> io::Result<()> {
    let state = App {
        database: path.to_owned(),
        allow_public_tree_creation: env::var("BONSAI_ALLOW_PUBLIC_TREE_CREATION").as_deref()
            == Ok("true"),
    };
    let app = Router::new()
        .route("/api/config", get(config))
        .route(
            "/api/trees",
            post(create_tree).get(|| async { StatusCode::NOT_FOUND }),
        )
        .route("/api/trees/{id}", get(show_tree))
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
    asset!("draw.js", "text/javascript"),
    asset!("model.js", "text/javascript"),
    asset!("view.js", "text/javascript"),
    asset!("garden.js", "text/javascript"),
    asset!("tree.js", "text/javascript"),
    asset!("flower.svg", "image/svg+xml"),
    asset!("mark.svg", "image/svg+xml"),
    asset!("landscape.webp", "image/webp"),
];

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

async fn show_tree(State(app): State<App>, uri: Uri) -> Result<impl IntoResponse, StatusCode> {
    let id = uri.path().rsplit('/').next().unwrap_or_default();
    if id.len() != 32 || !id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        return Err(StatusCode::NOT_FOUND);
    }

    let id = id.to_owned();
    let tree = spawn_blocking(move || read_tree(&app.database, &id))
        .await
        .map_err(internal_error)?
        .map_err(internal_error)?
        .ok_or(StatusCode::NOT_FOUND)?;
    Ok(([(header::CONTENT_TYPE, "application/json")], tree))
}

async fn create_tree(
    State(app): State<App>,
    request: Request,
) -> Result<impl IntoResponse, StatusCode> {
    if !app.allow_public_tree_creation {
        return Err(StatusCode::FORBIDDEN);
    }

    let tree = parse_tree(request).await.ok_or(StatusCode::BAD_REQUEST)?;
    let link = spawn_blocking(move || tree.create(&app.database))
        .await
        .map_err(internal_error)?
        .map_err(internal_error)?;
    Ok((StatusCode::CREATED, [(header::LOCATION, link)]))
}

async fn parse_tree(request: Request) -> Option<NewTree> {
    let content_type = request.headers().get(header::CONTENT_TYPE)?.to_str().ok()?;
    if !content_type
        .split(';')
        .next()?
        .trim()
        .eq_ignore_ascii_case("application/json")
    {
        return None;
    }

    // Preserve the API's 1024 UTF-16 unit limit while bounding the incoming UTF-8 bytes.
    let bytes = to_bytes(request.into_body(), 3 * 1024).await.ok()?;
    let body = str::from_utf8(&bytes).ok()?;
    if body.encode_utf16().count() > 1024 {
        return None;
    }
    let value: Value = serde_json::from_str(body).ok()?;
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
    NewTree::new(title, limit).ok()
}

fn internal_error(error: impl Display) -> StatusCode {
    eprintln!("{error}");
    StatusCode::INTERNAL_SERVER_ERROR
}
