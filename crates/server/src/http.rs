use std::{
    collections::HashMap,
    env,
    fmt::Display,
    io::{self, Write},
    net::{IpAddr, Ipv6Addr, SocketAddr},
    path::{Path, PathBuf},
    pin::pin,
    sync::{Arc, LazyLock, Mutex, OnceLock, PoisonError},
    time::{Duration, Instant},
};

use axum::{
    Extension, Router,
    body::to_bytes,
    extract::{Path as Params, Request, State},
    http::{HeaderMap, HeaderValue, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use flate2::{Compression, write::GzEncoder};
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
    DEFAULT_BACKGROUND, DEFAULT_HOLDER, DEFAULT_LIMIT, KEY_BYTES, NewTree,
    messages::{Message, Outcome},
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
// Everyone reading a tree holds a connection while waiting for news. Cap the
// waits so that opening a page or posting a message always finds a free one.
const MAX_WAITS: usize = 384;
// One address can't use up either limit. People on the same network often
// share an address, so leave room for a crowd.
const CLIENT_CONNECTIONS: usize = 128;
const CLIENT_WAITS: usize = 64;
// How many seconds a client over either limit leaves before trying again.
const CHECK_INTERVAL: &str = "10";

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
    waits: Arc<Semaphore>,
    client_waits: ClientLimit,
    client_connections: ClientLimit,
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
        waits: Arc::new(Semaphore::new(MAX_WAITS)),
        client_waits: ClientLimit::new(CLIENT_WAITS),
        client_connections: ClientLimit::new(CLIENT_CONNECTIONS),
    };
    let trust_proxy = state.trust_proxy;
    let clients = state.client_connections.clone();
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
        .layer(middleware::from_fn_with_state(state.clone(), limit_client))
        // Later layers wrap earlier ones, so this covers refusals too.
        .layer(middleware::map_response(
            |mut response: Response| async move {
                response.headers_mut().extend(SECURITY_HEADERS);
                response
            },
        ))
        .with_state(state);

    let listener = TcpListener::bind(address).await?;
    println!("Bonsai at http://{}/", listener.local_addr()?);
    accept(listener, app, clients, trust_proxy).await
}

// axum::serve has no timer, so it would let a stalled client hold its
// connection forever.
async fn accept(
    listener: TcpListener,
    app: Router,
    clients: ClientLimit,
    trust_proxy: bool,
) -> io::Result<()> {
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
        // A trusted proxy opens every connection itself, so limit_client counts
        // its clients once a request names them. Otherwise hang up on an
        // address that has too many.
        let client = if trust_proxy {
            None
        } else {
            let Some(client) = clients.claim(network(peer.ip())) else {
                continue;
            };
            Some(client)
        };
        let builder = builder.clone();
        // The service lasts as long as the connection, and so does its slot.
        let service = TowerToHyperService::new(
            app.clone()
                .layer(Extension(peer))
                .layer(Extension(ProxySlot::default())),
        );
        tokio::spawn(async move {
            let _slots = (slot, client);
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

// Counts what each address holds at the moment. Dropping a slot frees it,
// including when a client hangs up in the middle of a request.
#[derive(Clone)]
struct ClientLimit {
    most: usize,
    held: Arc<Mutex<HashMap<IpAddr, usize>>>,
}

struct ClientSlot {
    ip: IpAddr,
    held: Arc<Mutex<HashMap<IpAddr, usize>>>,
}

impl ClientLimit {
    fn new(most: usize) -> Self {
        Self {
            most,
            held: Arc::default(),
        }
    }

    fn claim(&self, ip: IpAddr) -> Option<ClientSlot> {
        let mut held = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        let count = held.entry(ip).or_default();
        if *count >= self.most {
            return None;
        }
        *count += 1;
        Some(ClientSlot {
            ip,
            held: self.held.clone(),
        })
    }
}

impl Drop for ClientSlot {
    fn drop(&mut self) {
        let mut held = self.held.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(count) = held.get_mut(&self.ip) {
            *count -= 1;
            if *count == 0 {
                held.remove(&self.ip);
            }
        }
    }
}

// The client a proxied connection is serving, counted until it closes.
#[derive(Clone, Default)]
struct ProxySlot(Arc<Mutex<Option<ClientSlot>>>);

impl ProxySlot {
    fn assign(&self, limit: &ClientLimit, ip: IpAddr) -> bool {
        let mut held = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        // Release first. A client at the limit can still use this connection,
        // and the proxy may have handed it to someone else.
        *held = None;
        *held = limit.claim(ip);
        held.is_some()
    }
}

async fn limit_client(
    State(app): State<App>,
    Extension(peer): Extension<SocketAddr>,
    Extension(slot): Extension<ProxySlot>,
    request: Request,
    next: Next,
) -> Response {
    if app.trust_proxy {
        let ip = client_ip(peer.ip(), request.headers(), true);
        if !slot.assign(&app.client_connections, ip) {
            // Not a 429, which the web client takes for a limit on new trees or
            // for no news. Close the connection, since nobody's slot covers it.
            return (
                StatusCode::SERVICE_UNAVAILABLE,
                [
                    (header::RETRY_AFTER, CHECK_INTERVAL),
                    (header::CONNECTION, "close"),
                ],
            )
                .into_response();
        }
    }
    next.run(request).await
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
    network(forwarded.unwrap_or(peer))
}

fn network(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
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
    asset!("font.js", "text/javascript"),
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
    asset!("manifest.webmanifest", "application/manifest+json"),
    asset!("icon-192.png", "image/png"),
    asset!("icon-512.png", "image/png"),
    asset!("landscape.webp", "image/webp"),
    asset!("blossom.webp", "image/webp"),
    asset!("moonrise.webp", "image/webp"),
    asset!("noel.webp", "image/webp"),
    asset!("evergreen.webp", "image/webp"),
    asset!("starlight.webp", "image/webp"),
    asset!("atkinson.woff2", "font/woff2"),
    asset!("atkinson-ext.woff2", "font/woff2"),
    asset!("opendyslexic.woff2", "font/woff2"),
    asset!("opendyslexic-bold.woff2", "font/woff2"),
    asset!("fonts.txt", "text/plain; charset=utf-8"),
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
    let index = ASSETS
        .iter()
        .position(|(name, _, _)| *name == path)
        .ok_or(StatusCode::NOT_FOUND)?;
    let (_, mime, bytes) = ASSETS[index];
    // A weak tag, since it names the build and not one encoding of one file.
    let tag = format!("W/\"{}\"", ASSET_VERSION.as_str());
    let mut response = if is_current(&headers, &tag) {
        StatusCode::NOT_MODIFIED.into_response()
    } else if is_text(mime) && accepts_gzip(&headers) {
        let encoding = [
            (header::CONTENT_TYPE, mime),
            (header::CONTENT_ENCODING, "gzip"),
        ];
        (encoding, gzipped(index)).into_response()
    } else {
        ([(header::CONTENT_TYPE, mime)], bytes).into_response()
    };
    let headers = response.headers_mut();
    headers.insert(
        header::ETAG,
        HeaderValue::try_from(tag).map_err(internal_error)?,
    );
    if is_text(mime) {
        headers.insert(
            header::VARY,
            HeaderValue::from_name(header::ACCEPT_ENCODING),
        );
    }
    Ok(response)
}

// The images and fonts are already compressed. SVG is text.
fn is_text(mime: &str) -> bool {
    !matches!(mime, "image/png" | "image/webp" | "font/woff2")
}

// Compress a file the first time someone asks for it and keep the result.
fn gzipped(index: usize) -> &'static [u8] {
    static GZIPPED: [OnceLock<Vec<u8>>; ASSETS.len()] = [const { OnceLock::new() }; ASSETS.len()];
    GZIPPED[index].get_or_init(|| {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::best());
        encoder
            .write_all(ASSETS[index].2)
            .and_then(|()| encoder.finish())
            .expect("a Vec accepts every write")
    })
}

fn accepts_gzip(headers: &HeaderMap) -> bool {
    let mut gzip = None;
    let mut any = false;
    for entry in headers
        .get_all(header::ACCEPT_ENCODING)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
    {
        let (coding, weight) = entry.split_once(';').unwrap_or((entry, ""));
        // A weight of zero refuses a coding.
        let accepted = weight
            .trim()
            .strip_prefix("q=")
            .and_then(|q| q.parse::<f32>().ok())
            .is_none_or(|q| q > 0.0);
        match coding.trim() {
            "*" => any = accepted,
            name if name.eq_ignore_ascii_case("gzip") => gzip = Some(accepted),
            _ => {}
        }
    }
    gzip.unwrap_or(any)
}

// If-None-Match compares weakly. A proxy that compresses a response can turn
// our tag into a weak one, which the client then sends back.
fn is_current(headers: &HeaderMap, tag: &str) -> bool {
    fn opaque(tag: &str) -> &str {
        let tag = tag.trim();
        tag.strip_prefix("W/").unwrap_or(tag)
    }
    headers
        .get(header::IF_NONE_MATCH)
        .and_then(|known| known.to_str().ok())
        .is_some_and(|known| known.split(',').any(|known| opaque(known) == opaque(tag)))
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
    Extension(peer): Extension<SocketAddr>,
    Params((id, first)): Params<(String, u32)>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    if !valid_id(&id) || first == 0 {
        return Err(StatusCode::NOT_FOUND);
    }

    // Subscribe before reading so a commit between the read and the wait
    // can't be missed. Notifications carry no messages or credentials.
    let mut changes = app.changes.subscribe();
    let (mut tag, mut body) = sync_page(&app.database, &id, first).await?;
    if is_current(&headers, &tag) {
        // Without a free slot, the reader checks back later instead of waiting.
        let ip = client_ip(peer.ip(), &headers, app.trust_proxy);
        let slots = app.waits.try_acquire().ok().zip(app.client_waits.claim(ip));
        if slots.is_none() {
            return Ok((
                StatusCode::TOO_MANY_REQUESTS,
                [(header::RETRY_AFTER, CHECK_INTERVAL)],
            )
                .into_response());
        }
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
        if is_current(&headers, &tag) {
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
    let submission = submission_key(request.headers())?;
    let message = timeout(BODY_TIMEOUT, parse_message(request))
        .await
        .map_err(|_| StatusCode::REQUEST_TIMEOUT)?
        .ok_or(StatusCode::BAD_REQUEST)?;
    let outcome = spawn_blocking(move || {
        let outcome = message.submit(&app.database, &id, hash, submission)?;
        if matches!(outcome, Outcome::Posted(_)) {
            let _ = app.changes.send(id);
        }
        Ok::<_, crate::Error>(outcome)
    })
    .await
    .map_err(internal_error)?
    .map_err(internal_error)?;
    let tree = match outcome {
        Outcome::Posted(tree) => tree,
        Outcome::Refused => return Err(StatusCode::FORBIDDEN),
        Outcome::Conflict => return Err(StatusCode::UNPROCESSABLE_ENTITY),
    };
    Ok((
        StatusCode::CREATED,
        [(header::CONTENT_TYPE, "application/json")],
        tree,
    ))
}

// The client picks a random key for each message and repeats it on a retry.
// Require some length, since everyone posting under a link shares its keys.
fn submission_key(headers: &HeaderMap) -> Result<Option<blake3::Hash>, StatusCode> {
    let mut keys = headers.get_all("idempotency-key").iter();
    match (keys.next(), keys.next()) {
        (None, _) => Ok(None),
        (Some(key), None) if (16..=128).contains(&key.len()) => {
            Ok(Some(blake3::hash(key.as_bytes())))
        }
        _ => Err(StatusCode::BAD_REQUEST),
    }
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
    fn an_address_gets_its_slots_back_when_it_lets_go() {
        let limit = ClientLimit::new(2);
        let (a, b) = ([192, 0, 2, 1].into(), [192, 0, 2, 2].into());
        let first = limit.claim(a);
        let second = limit.claim(a);
        assert!(first.is_some() && second.is_some());
        assert!(limit.claim(a).is_none());
        assert!(limit.claim(b).is_some());
        drop(first);
        let third = limit.claim(a);
        assert!(third.is_some());
        assert!(limit.claim(a).is_none());
        drop((second, third));
        assert!(limit.held.lock().unwrap().is_empty());
    }

    #[test]
    fn gzip_is_used_only_when_the_client_accepts_it() {
        let accepts = |value: &'static str| {
            let headers = [(header::ACCEPT_ENCODING, HeaderValue::from_static(value))];
            accepts_gzip(&HeaderMap::from_iter(headers))
        };
        assert!(!accepts_gzip(&HeaderMap::new()));
        for value in ["gzip", "br, GZIP;q=0.5", "deflate , gzip ; q=1", "*"] {
            assert!(accepts(value), "{value}");
        }
        for value in ["", "br", "identity", "gzip;q=0", "gzip; q=0.0, *", "*;q=0"] {
            assert!(!accepts(value), "{value}");
        }
    }

    #[test]
    fn a_tag_matches_after_a_proxy_weakens_it() {
        let matches = |known: &'static str, tag| {
            let headers = [(header::IF_NONE_MATCH, HeaderValue::from_static(known))];
            is_current(&HeaderMap::from_iter(headers), tag)
        };
        assert!(!is_current(&HeaderMap::new(), "\"a\""));
        assert!(matches("\"a\"", "\"a\""));
        assert!(matches("W/\"a\"", "\"a\""));
        assert!(matches("\"b\", \"a\"", "W/\"a\""));
        assert!(!matches("\"b\"", "\"a\""));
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
