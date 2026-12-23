use std::{
    collections::HashMap,
    env,
    fmt::Display,
    io,
    net::{IpAddr, Ipv6Addr, SocketAddr},
    path::{Path, PathBuf},
    pin::pin,
    sync::{Arc, LazyLock, Mutex, PoisonError},
    time::{Duration, Instant},
};

use axum::{
    Extension, Router,
    body::to_bytes,
    extract::{Path as Params, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, Uri, header},
    middleware,
    response::{IntoResponse, Response},
    routing::{get, post},
};
use hyper_util::{
    rt::{TokioExecutor, TokioIo, TokioTimer},
    server::conn::auto::Builder,
    service::TowerToHyperService,
};
use serde_json::{Value, json};
use tokio::{
    net::TcpListener,
    sync::{Semaphore, broadcast},
    task::spawn_blocking,
    time::{sleep, timeout},
};

use crate::{
    DEFAULT_BACKGROUND, DEFAULT_HOLDER, DEFAULT_LIMIT, KEY_BYTES, NewTree, messages::Message,
    read_tree, read_trees,
};

// Also bounds how long an idle connection stays open between requests.
const HEADER_TIMEOUT: Duration = Duration::from_secs(10);
const BODY_TIMEOUT: Duration = Duration::from_secs(10);
// After its lifetime a connection finishes the current response and closes.
// The grace period outlasts a sync wait and cuts off clients that stop reading.
const CONNECTION_LIFETIME: Duration = Duration::from_secs(60);
const CONNECTION_GRACE: Duration = Duration::from_secs(30);
// Leaves descriptors for SQLite under the usual limit of 1024. Further
// connections wait in the listen queue.
const MAX_CONNECTIONS: usize = 512;

const CREATION_INTERVAL: Duration = Duration::from_secs(5 * 60);

const SECURITY_HEADERS: [(header::HeaderName, HeaderValue); 4] = [
    (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
    (
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "default-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
        ),
    ),
    // The tree ID in a link grants read access.
    (
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    ),
    (
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    ),
];

#[derive(Clone)]
struct App {
    database: PathBuf,
    allow_public_tree_creation: bool,
    trust_proxy: bool,
    creations: CreationLimit,
    changes: broadcast::Sender<String>,
}

#[tokio::main(flavor = "current_thread")]
pub async fn serve(path: &Path, address: &str) -> io::Result<()> {
    let state = App {
        database: path.to_owned(),
        changes: broadcast::Sender::new(128),
        allow_public_tree_creation: env::var("BONSAI_ALLOW_PUBLIC_TREE_CREATION").as_deref()
            == Ok("true"),
        trust_proxy: env::var("BONSAI_TRUST_PROXY").as_deref() == Ok("true"),
        creations: CreationLimit::default(),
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
                response.headers_mut().extend(SECURITY_HEADERS);
                response
            },
        ))
        .with_state(state);

    let listener = TcpListener::bind(address).await?;
    println!("Bonsai at http://{}/", listener.local_addr()?);
    accept(listener, app).await
}

// axum::serve has no timer, so it would let a stalled client hold its
// connection forever.
async fn accept(listener: TcpListener, app: Router) -> io::Result<()> {
    let mut builder = Builder::new(TokioExecutor::new()).http1_only();
    builder
        .http1()
        .timer(TokioTimer::new())
        .header_read_timeout(HEADER_TIMEOUT);
    let slots = Arc::new(Semaphore::new(MAX_CONNECTIONS));

    loop {
        let slot = slots
            .clone()
            .acquire_owned()
            .await
            .map_err(io::Error::other)?;
        let (stream, peer) = match listener.accept().await {
            Ok(accepted) => accepted,
            Err(error) => {
                // A client can hang up before it is accepted. Anything else,
                // such as running out of descriptors, needs time to clear.
                if !matches!(
                    error.kind(),
                    io::ErrorKind::ConnectionAborted | io::ErrorKind::ConnectionReset
                ) {
                    eprintln!("{error}");
                    sleep(Duration::from_secs(1)).await;
                }
                continue;
            }
        };
        let builder = builder.clone();
        let service = TowerToHyperService::new(app.clone().layer(Extension(peer)));
        tokio::spawn(async move {
            let _slot = slot;
            let mut connection = pin!(builder.serve_connection(TokioIo::new(stream), service));
            if timeout(CONNECTION_LIFETIME, connection.as_mut())
                .await
                .is_err()
            {
                connection.as_mut().graceful_shutdown();
                let _ = timeout(CONNECTION_GRACE, connection).await;
            }
        });
    }
}

// The last creation from each address, kept in memory for one interval.
#[derive(Clone, Default)]
struct CreationLimit(Arc<Mutex<HashMap<IpAddr, Instant>>>);

impl CreationLimit {
    // Claim the address before creating so concurrent requests can't both pass.
    // An early request gets the remaining wait instead.
    fn claim(&self, ip: IpAddr, now: Instant) -> Result<(), Duration> {
        let mut claims = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        claims.retain(|_, at| now.saturating_duration_since(*at) < CREATION_INTERVAL);
        if let Some(at) = claims.get(&ip) {
            return Err(CREATION_INTERVAL - now.saturating_duration_since(*at));
        }
        claims.insert(ip, now);
        Ok(())
    }

    fn release(&self, ip: IpAddr) {
        let mut claims = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        claims.remove(&ip);
    }
}

fn client_ip(peer: IpAddr, headers: &HeaderMap, trust_proxy: bool) -> IpAddr {
    // The proxy appends the address it saw. Clients can forge earlier entries.
    let forwarded = headers
        .get_all("x-forwarded-for")
        .iter()
        .next_back()
        .filter(|_| trust_proxy)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.rsplit(',').next())
        .and_then(|ip| ip.trim().parse().ok());
    match forwarded.unwrap_or(peer).to_canonical() {
        // One IPv6 subscriber usually controls a whole /64.
        IpAddr::V6(ip) => Ipv6Addr::from_bits(ip.to_bits() & (u128::MAX << 64)).into(),
        ip => ip,
    }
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
    asset!("props.js", "text/javascript"),
    asset!("shaders.js", "text/javascript"),
    asset!("world.js", "text/javascript"),
    asset!("view.js", "text/javascript"),
    asset!("garden.js", "text/javascript"),
    asset!("sync.js", "text/javascript"),
    asset!("reader.js", "text/javascript"),
    asset!("keepsake.js", "text/javascript"),
    asset!("haiku.js", "text/javascript"),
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

// The HTML, scripts and styles must agree even if only one file changed.
// Use the same build identifier for revalidation and the offline cache.
static ASSET_VERSION: LazyLock<String> = LazyLock::new(|| {
    let mut hash = blake3::Hasher::new();
    for &(path, _, bytes) in ASSETS {
        hash.update(path.as_bytes()).update(bytes);
    }
    format!("bonsai-assets-{}", hash.finalize())
});

async fn asset_manifest() -> impl IntoResponse {
    static MANIFEST: LazyLock<String> = LazyLock::new(|| {
        let paths: Vec<_> = ASSETS
            .iter()
            .map(|&(path, _, _)| path)
            .filter(|&path| path != "/sw.js")
            .collect();
        format!(
            "const cacheName = '{}';\nconst assets = {};",
            ASSET_VERSION.as_str(),
            json!(paths)
        )
    });
    (
        [(header::CONTENT_TYPE, "text/javascript")],
        MANIFEST.as_str(),
    )
}

async fn asset(uri: Uri, headers: HeaderMap) -> Result<Response, StatusCode> {
    let path = match uri.path() {
        "/" => "/index.html",
        path => path,
    };
    let &(_, mime, bytes) = ASSETS
        .iter()
        .find(|(name, _, _)| *name == path)
        .ok_or(StatusCode::NOT_FOUND)?;
    let tag = format!("\"{}\"", ASSET_VERSION.as_str());
    let known = headers.get(header::IF_NONE_MATCH);
    if known.is_some_and(|v| v == &tag) {
        return Ok((StatusCode::NOT_MODIFIED, [(header::ETAG, tag)]).into_response());
    }
    Ok(([(header::CONTENT_TYPE, mime), (header::ETAG, &tag)], bytes).into_response())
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
    Extension(peer): Extension<SocketAddr>,
    request: Request,
) -> Result<Response, StatusCode> {
    if !app.allow_public_tree_creation {
        return Err(StatusCode::FORBIDDEN);
    }

    let ip = client_ip(peer.ip(), request.headers(), app.trust_proxy);
    let tree = timeout(BODY_TIMEOUT, parse_tree(request))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .ok_or(StatusCode::BAD_REQUEST)?;
    if let Err(wait) = app.creations.claim(ip, Instant::now()) {
        let seconds = wait.as_secs_f64().ceil() as u64;
        return Ok((
            StatusCode::TOO_MANY_REQUESTS,
            [(header::RETRY_AFTER, seconds.to_string())],
        )
            .into_response());
    }
    let created = spawn_blocking(move || {
        tree.create(&app.database)
            .inspect_err(|_| app.creations.release(ip))
    })
    .await
    .map_err(internal_error)?
    .map_err(internal_error)?;
    Ok((
        StatusCode::CREATED,
        [(header::LOCATION, created.link)],
        [(header::CONTENT_TYPE, "application/json")],
        json!({ "accessKey": created.access_key }).to_string(),
    )
        .into_response())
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
    let message = timeout(BODY_TIMEOUT, parse_message(request))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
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
        || text.encode_utf16().count() > 300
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creation_reopens_after_the_interval_or_a_failure() {
        let limit = CreationLimit::default();
        let (a, b) = ([192, 0, 2, 1].into(), [192, 0, 2, 2].into());
        let start = Instant::now();
        let second = Duration::from_secs(1);
        assert_eq!(limit.claim(a, start), Ok(()));
        assert_eq!(limit.claim(b, start), Ok(()));
        // A refused request doesn't extend the wait.
        assert_eq!(
            limit.claim(a, start + CREATION_INTERVAL - second),
            Err(second)
        );
        assert_eq!(limit.claim(a, start + CREATION_INTERVAL), Ok(()));
        limit.release(a);
        assert_eq!(limit.claim(a, start + CREATION_INTERVAL), Ok(()));
    }

    #[test]
    fn only_a_trusted_proxy_can_name_the_client() {
        let peer = IpAddr::from([127, 0, 0, 1]);
        let ip = |value: &str, trust| {
            let mut headers = HeaderMap::new();
            headers.append("x-forwarded-for", HeaderValue::from_static("203.0.113.9"));
            headers.append("x-forwarded-for", HeaderValue::from_str(value).unwrap());
            client_ip(peer, &headers, trust).to_string()
        };
        assert_eq!(ip("192.0.2.1", false), "127.0.0.1");
        assert_eq!(ip("192.0.2.1", true), "192.0.2.1");
        assert_eq!(ip("198.51.100.7, 192.0.2.1", true), "192.0.2.1");
        assert_eq!(ip("unknown", true), "127.0.0.1");
        assert_eq!(ip("::ffff:192.0.2.1", true), "192.0.2.1");
        assert_eq!(ip("2001:db8:1:2:3:4:5:6", true), "2001:db8:1:2::");
        assert_eq!(client_ip(peer, &HeaderMap::new(), true), peer);
    }
}
