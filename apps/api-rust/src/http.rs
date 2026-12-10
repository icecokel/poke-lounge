use crate::{
    actors::{Operation, Rooms},
    compute::{Compute, ENGINE_VERSION},
    config::{Config, REQUEST_TIMEOUT},
    data::{BugReport, Data, PlaySession},
    domain::{
        AiDifficulty, CreateRoom, GameCommand, normalize_code, normalize_name, session_hash,
        validate_player_id,
    },
    error::{AppError, AppResult},
    repository::Repository,
};
use axum::{
    Json, Router,
    extract::{
        ConnectInfo, DefaultBodyLimit, MatchedPath, Path, Query, Request, State,
        rejection::JsonRejection,
    },
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{any, get, post},
};
use ipnet::IpNet;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    net::{IpAddr, Ipv6Addr, SocketAddr},
    sync::{Arc, atomic::Ordering},
    time::{Duration, Instant},
};
use tokio::sync::{Mutex, Semaphore};
use tokio_util::sync::CancellationToken;
use tower_http::cors::CorsLayer;
use tracing::Instrument;
use uuid::Uuid;

#[derive(Clone)]
pub struct AppState {
    pub release: String,
    pub repository: Repository,
    pub rooms: Rooms,
    pub compute: Compute,
    pub data: Data,
    pub auth: crate::auth::Auth,
    pub league: Option<Arc<crate::league::League>>,
    pub shutdown: CancellationToken,
    pub started: Instant,
    pub requests: Arc<Semaphore>,
    pub sockets: Arc<Semaphore>,
    pub pending_sockets: Arc<Semaphore>,
    pub pending_by_ip: Arc<std::sync::Mutex<HashMap<IpAddr, usize>>>,
    /// Open WebSockets (pending or subscribed) per client key, see `client_ip`.
    pub open_by_ip: Arc<std::sync::Mutex<HashMap<IpAddr, usize>>>,
    pub origins: Arc<Vec<HeaderValue>>,
    pub trusted_proxies: Arc<Vec<IpNet>>,
    pub budgets: Arc<Mutex<HashMap<IpAddr, Budget>>>,
}
pub struct Budget {
    since: Instant,
    count: u32,
    creates: u32,
    diagnostics: u32,
    rom: u32,
    discord_starts: u32,
    discord_callbacks: u32,
    limited_logged: bool,
    discord_limited_logged: bool,
}
impl Budget {
    fn fresh(since: Instant) -> Self {
        Self {
            since,
            count: 0,
            creates: 0,
            diagnostics: 0,
            rom: 0,
            discord_starts: 0,
            discord_callbacks: 0,
            limited_logged: false,
            discord_limited_logged: false,
        }
    }
}
const BUDGET_WINDOW: Duration = Duration::from_secs(60);
const TRACKED_CLIENTS: usize = 4096;
static CONCURRENCY_LIMIT_LOGGED_S: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
static CLIENT_TABLE_LIMIT_LOGGED_S: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
static ORIGIN_REJECTED_LOGGED_S: std::sync::atomic::AtomicU64 =
    std::sync::atomic::AtomicU64::new(0);
/// Marks a response whose rejection was already logged at a bounded rate, so `api.request` drops
/// to debug for it instead of writing one warn line per request.
#[derive(Clone, Copy)]
pub(crate) struct RateLoggedRejection;
/// The quiet response of `error`, marked so `api.request` does not log it at warn either.
pub(crate) fn rate_logged_response(error: AppError) -> Response {
    let mut response = error.into_quiet_response();
    response.extensions_mut().insert(RateLoggedRejection);
    response
}
/// Short, stable tag for a client key: SHA-256 prefix, so the raw address never reaches the log.
pub(crate) fn client_tag(ip: IpAddr) -> String {
    let mut hash = crate::repository::hash_bytes(ip.to_string().as_bytes());
    hash.truncate(12);
    hash
}
/// True at most once per second per slot: overload rejections must not turn into log floods.
pub(crate) fn first_this_second(slot: &std::sync::atomic::AtomicU64) -> bool {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs());
    slot.swap(now, std::sync::atomic::Ordering::Relaxed) != now
}
pub fn router(state: AppState, config: &Config, league: Router<AppState>) -> Router {
    Router::new()
        .route(
            "/",
            get(|| async { success(json!("Poke Lounge Rust API")) }),
        )
        .route("/health", get(ready))
        .route("/health/live", get(live))
        .route("/health/ready", get(ready))
        .route("/diagnostics/client-errors", post(client_error))
        .route("/diagnostics/bug-reports", post(bug_report))
        .route("/usage/sessions", post(play_session))
        .route("/poke-lounge/rom-data", get(rom))
        .route("/poke-lounge/rooms", post(create))
        .route("/poke-lounge/rooms/public", get(public_rooms))
        .route("/poke-lounge/rooms/quick-play", post(quick_play))
        .route("/poke-lounge/rooms/{code}", get(snapshot))
        .route("/poke-lounge/rooms/{code}/join", post(join))
        .route("/poke-lounge/rooms/{code}/ready", post(set_ready))
        .route("/poke-lounge/rooms/{code}/round-ready", post(round_ready))
        .route("/poke-lounge/rooms/{code}/start", post(start))
        .route("/poke-lounge/rooms/{code}/ai-participants", post(add_ai))
        .route("/poke-lounge/rooms/{code}/ai-fill", post(set_ai_fill))
        .route(
            "/poke-lounge/rooms/{code}/ai-participants/{player}/difficulty",
            post(set_ai_difficulty),
        )
        .route(
            "/poke-lounge/rooms/{code}/ai-participants/{player}/remove",
            post(remove_ai),
        )
        .route("/poke-lounge/rooms/{code}/party-snapshot", post(party))
        .route("/poke-lounge/rooms/{code}/leave", post(leave))
        .route(
            "/poke-lounge/rooms/{code}/matches/{battle}/progression-party",
            get(progression_party),
        )
        .route(
            "/poke-lounge/rooms/{code}/matches/{battle}/session-actions",
            post(action),
        )
        .route(
            "/poke-lounge/rooms/{code}/matches/{battle}/actions",
            post(account_disabled),
        )
        .route(
            "/poke-lounge/rooms/{code}/competitive-seat",
            post(account_disabled),
        )
        .route(
            "/poke-lounge/rooms/{code}/result",
            post(|| async {
                AppError::Invalid("Only the server may determine tournament results")
            }),
        )
        .route("/poke-lounge/ws", any(crate::socket::upgrade))
        .route("/auth/discord/start", get(crate::auth::discord_start))
        .route("/auth/discord/callback", get(crate::auth::discord_callback))
        .route("/auth/me", get(crate::auth::me))
        .route("/auth/logout", post(crate::auth::logout))
        .route("/game/result", post(account_disabled))
        .route(
            "/game/poke-lounge/state",
            get(account_disabled).put(account_disabled),
        )
        .merge(league)
        .fallback(|| async {
            (
                StatusCode::NOT_FOUND,
                Json(json!({"success":false,"code":"ROUTE_NOT_FOUND"})),
            )
        })
        .layer(DefaultBodyLimit::max(128 * 1024))
        .layer(middleware::from_fn_with_state(state.clone(), limits))
        .layer(
            CorsLayer::new()
                .allow_origin(config.allowed_origins.clone())
                .allow_methods([
                    Method::GET,
                    Method::POST,
                    // PUT is used by the league routes; no route accepts DELETE.
                    Method::PUT,
                    Method::OPTIONS,
                ])
                .allow_headers([
                    header::AUTHORIZATION,
                    header::CONTENT_TYPE,
                    "x-idempotency-key".parse().expect("static header"),
                    "if-match-revision".parse().expect("static header"),
                    "x-room-instance".parse().expect("static header"),
                    "x-player-id".parse().expect("static header"),
                    "x-session-id".parse().expect("static header"),
                    "x-request-id".parse().expect("static header"),
                    "x-usage-visitor".parse().expect("static header"),
                    "x-league-save-trigger".parse().expect("static header"),
                    "x-league-save-keepalive".parse().expect("static header"),
                    "x-league-save-dirty-age-ms".parse().expect("static header"),
                    "x-league-save-client-rev".parse().expect("static header"),
                    "x-league-save-client-saved-at"
                        .parse()
                        .expect("static header"),
                    "x-league-save-writer".parse().expect("static header"),
                ])
                .expose_headers([
                    "x-request-id".parse().expect("static header"),
                    header::RETRY_AFTER,
                ])
                // The session cookie rides on credentialed requests from the exact web origins.
                .allow_credentials(true),
        )
        .layer(middleware::from_fn_with_state(state.clone(), diagnostics))
        .with_state(state)
}
pub fn success(data: Value) -> Json<Value> {
    Json(json!({"success":true,"data":data}))
}
async fn live(State(state): State<AppState>) -> Json<Value> {
    success(json!({"status":"ok","backend":"rust","uptime":state.started.elapsed().as_secs()}))
}
async fn ready(State(state): State<AppState>) -> AppResult<Json<Value>> {
    if state.shutdown.is_cancelled() {
        return Err(AppError::Unavailable);
    }
    let (now, _, _) = tokio::try_join!(
        state.repository.now(),
        state.compute.ready(),
        state.data.ready()
    )?;
    Ok(success(
        json!({"status":"ok","backend":"rust","engineVersion":ENGINE_VERSION.trim(),"serverNowMs":now,"lastRoomTickMs":state.rooms.last_tick_ms.load(Ordering::Relaxed),"uptime":state.started.elapsed().as_secs()}),
    ))
}
/// The key every per-client table is charged to: the client address, with IPv6 cut to its /64.
/// One IPv6 subscriber usually holds a whole /64, so full addresses would let one client appear
/// as unlimited clients. IPv4 (including IPv4-mapped IPv6) stays the full address.
pub(crate) fn client_ip(peer: IpAddr, headers: &HeaderMap, trusted: &[IpNet]) -> IpAddr {
    match forwarded_client(peer, headers, trusted) {
        IpAddr::V6(ip) => IpAddr::V6(Ipv6Addr::from(u128::from(ip) & !u128::from(u64::MAX))),
        ip => ip,
    }
}
/// The peer is authoritative unless it is a configured proxy; then walk X-Forwarded-For from the right.
fn forwarded_client(peer: IpAddr, headers: &HeaderMap, trusted: &[IpNet]) -> IpAddr {
    let peer = peer.to_canonical();
    let is_trusted = |ip: &IpAddr| trusted.iter().any(|network| network.contains(ip));
    if !is_trusted(&peer) {
        return peer;
    }
    let mut client = peer;
    for value in headers.get_all("x-forwarded-for").iter().rev() {
        let Ok(value) = value.to_str() else {
            return peer;
        };
        for value in value.rsplit(',') {
            let Ok(ip) = value.trim().parse::<IpAddr>() else {
                return peer;
            };
            client = ip.to_canonical();
            if !is_trusted(&client) {
                return client;
            }
        }
    }
    client
}
async fn limits(State(state): State<AppState>, request: Request, next: Next) -> Response {
    if state.shutdown.is_cancelled() {
        return AppError::Unavailable.into_response();
    }
    let Ok(_permit) = state.requests.try_acquire() else {
        if first_this_second(&CONCURRENCY_LIMIT_LOGGED_S) {
            tracing::warn!(event = "http.limited", limit = "concurrent_requests", path = %request.uri().path());
        }
        return AppError::Busy.into_quiet_response();
    };
    // Charge the client before the Origin check, so a flood of foreign-Origin requests is limited too.
    if let Some(peer) = request.extensions().get::<ConnectInfo<SocketAddr>>() {
        let ip = client_ip(peer.0.ip(), request.headers(), &state.trusted_proxies);
        let now = Instant::now();
        let mut budgets = state.budgets.lock().await;
        if budgets.len() >= TRACKED_CLIENTS && !budgets.contains_key(&ip) {
            budgets.retain(|_, b| now.duration_since(b.since) < BUDGET_WINDOW);
            if budgets.len() >= TRACKED_CLIENTS {
                // Still full of live windows: forget the oldest window rather than refuse a newcomer.
                if first_this_second(&CLIENT_TABLE_LIMIT_LOGGED_S) {
                    tracing::warn!(event = "http.limited", limit = "tracked_clients", action = "evict_oldest", tracked = budgets.len(), path = %request.uri().path());
                }
                if let Some(oldest) = budgets
                    .iter()
                    .min_by_key(|(_, b)| b.since)
                    .map(|(key, _)| *key)
                {
                    budgets.remove(&oldest);
                }
            }
        }
        let budget = budgets.entry(ip).or_insert_with(|| Budget::fresh(now));
        if now.duration_since(budget.since) >= BUDGET_WINDOW {
            *budget = Budget::fresh(now);
        }
        budget.count += 1;
        if request.method() == Method::POST
            && matches!(
                request.uri().path(),
                "/poke-lounge/rooms" | "/poke-lounge/rooms/quick-play"
            )
        {
            budget.creates += 1;
        }
        match request.uri().path() {
            "/diagnostics/client-errors" => budget.diagnostics += 1,
            // A person writes these by hand: ten a minute per client is already generous.
            "/diagnostics/bug-reports" if request.method() == Method::POST => {
                budget.diagnostics += 60
            }
            // A tab reports once a minute and when hidden: 120 a minute per client leaves room
            // for several tabs behind one address.
            "/usage/sessions" if request.method() == Method::POST => budget.diagnostics += 5,
            // About 2 MB each; a tab loads it once per game start.
            "/poke-lounge/rom-data" if request.method() == Method::GET => budget.rom += 1,
            _ => {}
        }
        let discord_limit = match request.uri().path() {
            "/auth/discord/start" => {
                budget.discord_starts += 1;
                (budget.discord_starts > 120).then_some("discord_starts_per_minute")
            }
            "/auth/discord/callback" => {
                budget.discord_callbacks += 1;
                (budget.discord_callbacks > 120).then_some("discord_callbacks_per_minute")
            }
            _ => None,
        };
        if budget.count > 6_000
            || budget.creates > 60
            || budget.diagnostics > 600
            || budget.rom > 30
            || discord_limit.is_some()
        {
            let limit = if budget.count > 6_000 {
                "requests_per_minute"
            } else if budget.creates > 60 {
                "creates_per_minute"
            } else if budget.diagnostics > 600 {
                "diagnostics_per_minute"
            } else if budget.rom > 30 {
                "rom_data_per_minute"
            } else {
                discord_limit.expect("Discord budget exceeded")
            };
            let limited_logged = if discord_limit == Some(limit) {
                &mut budget.discord_limited_logged
            } else {
                &mut budget.limited_logged
            };
            // Once per client per budget window, so a flooding client cannot flood the log.
            if !*limited_logged {
                *limited_logged = true;
                tracing::warn!(event = "http.limited", limit, path = %request.uri().path(), count = budget.count, creates = budget.creates, diagnostics = budget.diagnostics, rom = budget.rom);
            }
            if discord_limit == Some(limit) {
                return state.auth.discord_login_failed();
            }
            return AppError::Busy.into_quiet_response();
        }
    }
    if let Some(origin) = request.headers().get(header::ORIGIN)
        && !state.origins.contains(origin)
    {
        if first_this_second(&ORIGIN_REJECTED_LOGGED_S) {
            tracing::warn!(event = "http.origin_rejected", origin = %origin.to_str().unwrap_or("non-ascii").chars().take(120).collect::<String>(), path = %request.uri().path());
        }
        return rate_logged_response(AppError::Forbidden);
    }
    // WebSocket upgrades return immediately. The connection has separate limits and deadlines.
    let path = request.uri().path().to_owned();
    match tokio::time::timeout(REQUEST_TIMEOUT, next.run(request)).await {
        Ok(r) => r,
        Err(_) => {
            tracing::error!(event = "http.timeout", path = %path, timeout_ms = REQUEST_TIMEOUT.as_millis() as u64);
            AppError::Timeout.into_response()
        }
    }
}
async fn diagnostics(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let id = request
        .headers()
        .get("x-request-id")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value).ok())
        .filter(|value| value.get_version_num() == 4)
        .unwrap_or_else(Uuid::new_v4)
        .to_string();
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map(MatchedPath::as_str)
        .unwrap_or("unmatched")
        .to_owned();
    let method = request.method().clone();
    let room_code = request
        .uri()
        .path()
        .strip_prefix("/poke-lounge/rooms/")
        .filter(|_| route.contains("{code}"))
        .and_then(|path| path.split('/').next())
        .and_then(|code| normalize_code(code).ok());
    let command_id = request
        .headers()
        .get("x-idempotency-key")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value).ok())
        .filter(|value| value.get_version_num() == 4);
    let room_instance_id = request
        .headers()
        .get("x-room-instance")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value).ok());
    // Hash of the client key (see `client_ip`), so limits and failures can be tied to one client.
    let client = request
        .extensions()
        .get::<ConnectInfo<SocketAddr>>()
        .map(|peer| {
            client_tag(client_ip(
                peer.0.ip(),
                request.headers(),
                &state.trusted_proxies,
            ))
        })
        .unwrap_or_else(|| "unknown".to_owned());
    let start = Instant::now();
    let span = tracing::info_span!("http.request", request_id = %id, route = %route, method = %method, client = %client, room_instance_id = ?room_instance_id, room_code = ?room_code, command_id = ?command_id, release = %state.release);
    let mut response = next.run(request).instrument(span).await;
    response.headers_mut().insert(
        "x-request-id",
        HeaderValue::from_str(&id).expect("UUID header"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    let status = response.status().as_u16();
    let duration_ms = start.elapsed().as_millis() as u64;
    let rate_logged = response.extensions().get::<RateLoggedRejection>().is_some();
    if status >= 500 {
        tracing::error!(event="api.request",request_id=%id,%route,%method,%client,room_instance_id=?room_instance_id,room_code=?room_code,command_id=?command_id,release=%state.release,status,duration_ms);
    } else if status == StatusCode::TOO_MANY_REQUESTS.as_u16() || rate_logged {
        tracing::debug!(event="api.request",request_id=%id,%route,%method,%client,release=%state.release,status,duration_ms,limited=true);
    } else if status >= 400 || duration_ms >= 1_000 {
        tracing::warn!(event="api.request",request_id=%id,%route,%method,%client,room_instance_id=?room_instance_id,room_code=?room_code,command_id=?command_id,release=%state.release,status,duration_ms);
    } else if method == Method::GET && route.starts_with("/health") {
        tracing::debug!(event="api.request",request_id=%id,%route,%method,release=%state.release,status,duration_ms);
    } else {
        tracing::info!(event="api.request",request_id=%id,%route,%method,%client,room_instance_id=?room_instance_id,room_code=?room_code,command_id=?command_id,release=%state.release,status,duration_ms);
    }
    response
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ClientError {
    kind: String,
    code: String,
    request_id: Option<Uuid>,
    page: String,
    line: Option<u32>,
    column: Option<u32>,
    release: Option<String>,
    script: Option<String>,
    room_instance_id: Option<Uuid>,
    room_code: Option<String>,
    session_id: Option<String>,
    error_name: Option<String>,
    error_text: Option<String>,
    startup_step: Option<String>,
    resource_path: Option<String>,
    user_code: Option<String>,
    user_agent: Option<String>,
}

async fn client_error(payload: Result<Json<ClientError>, JsonRejection>) -> AppResult<StatusCode> {
    let payload = body(payload)?;
    let valid_label = crate::logging::valid_label;
    // Name the rejected field: a dropped report is otherwise invisible to operators.
    let invalid_field = [
        ("kind", !valid_label(&payload.kind, 32)),
        ("code", !valid_label(&payload.code, 64)),
        (
            "page",
            !matches!(payload.page.as_str(), "poke-lounge" | "other"),
        ),
        ("line", payload.line.is_some_and(|line| line > 1_000_000)),
        (
            "column",
            payload.column.is_some_and(|column| column > 1_000_000),
        ),
        (
            "release",
            payload.release.as_ref().is_some_and(|release| {
                release.len() != 40 || !release.bytes().all(|byte| byte.is_ascii_hexdigit())
            }),
        ),
        (
            "script",
            payload.script.as_ref().is_some_and(|script| {
                !script.starts_with("/_next/static/")
                    || script.len() > 200
                    || !script.bytes().all(|byte| {
                        byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'_' | b'.' | b'-')
                    })
            }),
        ),
        (
            "errorName",
            payload
                .error_name
                .as_ref()
                .is_some_and(|name| !valid_label(name, 48)),
        ),
        (
            "roomCode",
            payload
                .room_code
                .as_ref()
                .is_some_and(|code| !valid_label(code, 64)),
        ),
        (
            "sessionId",
            payload
                .session_id
                .as_ref()
                .is_some_and(|id| !valid_label(id, 80)),
        ),
        (
            "errorText",
            payload.error_text.as_ref().is_some_and(|text| {
                text.is_empty()
                    || text.len() > 8192
                    || text.chars().any(|character| {
                        character.is_control() && !matches!(character, '\n' | '\t')
                    })
            }),
        ),
        (
            "startupStep",
            payload.startup_step.as_ref().is_some_and(|step| {
                step.is_empty()
                    || step.len() > 48
                    || !step
                        .bytes()
                        .all(|byte| byte.is_ascii_lowercase() || byte == b'_')
            }),
        ),
        (
            "resourcePath",
            payload.resource_path.as_ref().is_some_and(|path| {
                path.len() > 200
                    || !(path.starts_with("/assets/") || path.starts_with("/game-data/"))
                    || path.contains("..")
                    || !path.bytes().all(|byte| {
                        byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'_' | b'.' | b'-')
                    })
            }),
        ),
        (
            "userCode",
            payload.user_code.as_ref().is_some_and(|code| {
                code.len() != 5 || !code.bytes().all(|byte| byte.is_ascii_digit())
            }),
        ),
        (
            "userAgent",
            payload.user_agent.as_ref().is_some_and(|agent| {
                agent.is_empty() || agent.len() > 1024 || agent.chars().any(char::is_control)
            }),
        ),
    ]
    .into_iter()
    .find_map(|(name, invalid)| invalid.then_some(name));
    if let Some(field) = invalid_field {
        tracing::warn!(event = "browser.report_rejected", field, kind = %payload.kind.chars().take(32).collect::<String>(), code = %payload.code.chars().take(64).collect::<String>());
        return Err(AppError::Invalid("Invalid diagnostic event"));
    }
    let detail: Value = payload
        .error_text
        .as_deref()
        .and_then(|text| serde_json::from_str(text).ok())
        .unwrap_or(Value::Null);
    let report_id = detail["reportId"]
        .as_str()
        .and_then(|id| Uuid::parse_str(id).ok());
    let occurred_at_ms = detail["at"]
        .as_u64()
        .filter(|at| *at <= 9_007_199_254_740_991);
    // Lifecycle reports flush breadcrumbs on leave/restore/dispose; they are not failures.
    let lifecycle = payload.kind == "runtime"
        && matches!(
            payload.code.as_str(),
            "PAGE_HIDDEN" | "PAGE_RESTORED" | "HISTORY_NAVIGATION" | "ROOM_DISPOSED"
        );
    macro_rules! browser_event {
        ($level:ident, $event:literal) => {
            tracing::$level!(
                event = $event,
        report_id = ?report_id,
        occurred_at_ms = ?occurred_at_ms,
        delivery_attempt = ?detail["attempt"].as_u64().filter(|attempt| *attempt <= 100_000),
        server_release = %crate::logging::release(),
        kind = %payload.kind,
        code = %payload.code,
        related_request_id = %payload.request_id.map(|id| id.to_string()).unwrap_or_else(|| "none".to_string()),
        page = %payload.page,
        line = ?payload.line,
        column = ?payload.column,
        release = %payload.release.as_deref().unwrap_or("none"),
        script = %payload.script.as_deref().unwrap_or("none"),
        room_instance_id = %payload.room_instance_id.map(|id| id.to_string()).unwrap_or_else(|| "none".to_string()),
        room_code = %payload.room_code.as_deref().unwrap_or("none"),
        session_fingerprint = ?payload.session_id.as_deref().map(|id| crate::repository::hash_bytes(id.as_bytes())),
        error_name = %payload.error_name.as_deref().unwrap_or("none"),
        error_text = %payload.error_text.as_deref().unwrap_or("none"),
        startup_step = %payload.startup_step.as_deref().unwrap_or("none"),
        resource_path = %payload.resource_path.as_deref().unwrap_or("none"),
        user_code = %payload.user_code.as_deref().unwrap_or("none"),
        user_agent = %payload.user_agent.as_deref().unwrap_or("none"),
            )
        };
    }
    if lifecycle {
        browser_event!(info, "browser.lifecycle");
    } else {
        browser_event!(warn, "browser.error");
    }
    Ok(StatusCode::NO_CONTENT)
}
fn body<T>(value: Result<Json<T>, JsonRejection>) -> AppResult<T> {
    value.map(|j| j.0).map_err(|rejection| {
        // Serde names the field and expected type; bound it since it can quote a wrong-typed value.
        let detail: String = rejection
            .body_text()
            .chars()
            .filter(|c| !c.is_control())
            .take(300)
            .collect();
        tracing::warn!(event = "http.body_rejected", status = rejection.status().as_u16(), detail = %detail);
        AppError::Invalid("Request body is invalid")
    })
}
fn command_id(headers: &HeaderMap) -> AppResult<String> {
    let value = headers
        .get("x-idempotency-key")
        .and_then(|v| v.to_str().ok())
        .ok_or(AppError::Invalid("X-Idempotency-Key required"))?;
    let id = Uuid::parse_str(value).map_err(|_| AppError::Invalid("Invalid idempotency key"))?;
    if id.get_version_num() != 4 || id.to_string() != value {
        return Err(AppError::Invalid(
            "Idempotency key must be canonical UUID v4",
        ));
    }
    Ok(value.into())
}
fn revision(headers: &HeaderMap) -> AppResult<u64> {
    headers
        .get("if-match-revision")
        .and_then(|h| h.to_str().ok())
        .filter(|v| !v.is_empty() && v.bytes().all(|b| b.is_ascii_digit()))
        .and_then(|v| v.parse().ok())
        .filter(|n| *n < 9_007_199_254_740_991)
        .ok_or(AppError::Invalid("If-Match-Revision required"))
}
fn optional_revision(headers: &HeaderMap) -> AppResult<Option<u64>> {
    headers
        .get("if-match-revision")
        .map(|_| revision(headers))
        .transpose()
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BugReportBody {
    report_id: Uuid,
    message: String,
    source: String,
    user_code: Option<String>,
    error_text: Option<String>,
    visitor_id: Option<Uuid>,
    release: Option<String>,
    locale: Option<String>,
    context: Option<Value>,
}

/// Keeps what a person typed readable and bounded: no control characters, at most `max` chars.
fn clean_text(value: &str, max: usize) -> String {
    value
        .chars()
        .filter(|c| !c.is_control() || matches!(c, '\n' | '\t'))
        .take(max)
        .collect::<String>()
        .trim()
        .to_owned()
}

/// Postgres `jsonb` cannot store U+0000, so a context holding it anywhere would fail the insert.
fn has_nul(value: &Value) -> bool {
    match value {
        Value::String(text) => text.contains('\0'),
        Value::Array(items) => items.iter().any(has_nul),
        Value::Object(map) => map
            .iter()
            .any(|(key, item)| key.contains('\0') || has_nul(item)),
        _ => false,
    }
}

async fn bug_report(
    State(state): State<AppState>,
    headers: HeaderMap,
    payload: Result<Json<BugReportBody>, JsonRejection>,
) -> AppResult<StatusCode> {
    let body = body(payload)?;
    let valid_label = crate::logging::valid_label;
    let message = clean_text(&body.message, 1_000);
    let context = body.context.unwrap_or(Value::Null);
    let valid = !message.is_empty()
        && body.report_id.get_version_num() == 4
        && valid_label(&body.source, 32)
        && body
            .user_code
            .as_ref()
            .is_none_or(|code| valid_label(code, 16))
        && body.visitor_id.is_none_or(|id| id.get_version_num() == 4)
        && body.release.as_ref().is_none_or(|release| {
            release.len() == 40 && release.bytes().all(|byte| byte.is_ascii_hexdigit())
        })
        && body
            .locale
            .as_ref()
            .is_none_or(|locale| valid_label(locale, 8))
        && (context.is_null() || context.is_object())
        && !has_nul(&context)
        && context.to_string().len() <= 32 * 1024;
    if !valid {
        return Err(AppError::Invalid("Bug report is invalid"));
    }
    let agent = headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    let (browser, os, device) = classify_user_agent(agent);
    let report = BugReport {
        id: body.report_id,
        message,
        source: body.source,
        user_code: body.user_code,
        error_text: body
            .error_text
            .map(|text| clean_text(&text, 300))
            .filter(|text| !text.is_empty()),
        visitor_id: body.visitor_id,
        release: body.release,
        browser,
        os,
        device,
        locale: body.locale,
        context,
    };
    state.data.record_bug_report(&report).await?;
    // The message itself stays in the database; the log only says that one arrived.
    tracing::info!(event = "browser.bug_report", report_id = %report.id, source = %report.source, user_code = report.user_code.as_deref().unwrap_or("none"), browser, os, device);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PlaySessionReport {
    session_id: Uuid,
    visitor_id: Uuid,
    active_ms: u32,
    entry_screen: String,
    screen: String,
    screens: HashMap<String, u32>,
    locale: Option<String>,
}

const PLAY_SESSION_MAX_MS: u32 = 24 * 60 * 60 * 1_000;

/// Coarse browser, system and device labels; the raw user agent is never stored.
fn classify_user_agent(agent: &str) -> (&'static str, &'static str, &'static str) {
    let has = |needle: &str| agent.contains(needle);
    // In-app and vendor browsers also say "Chrome" or "Safari", so they go first.
    let browser = if has("KAKAOTALK") {
        "kakaotalk"
    } else if has("NAVER(") {
        "naver"
    } else if has("SamsungBrowser") {
        "samsung"
    } else if has("Whale/") {
        "whale"
    } else if has("Edg/") || has("EdgA/") || has("EdgiOS/") {
        "edge"
    } else if has("OPR/") || has("Opera") {
        "opera"
    } else if has("Firefox/") || has("FxiOS/") {
        "firefox"
    } else if has("Chrome/") || has("CriOS/") {
        "chrome"
    } else if has("Safari/") {
        "safari"
    } else {
        "other"
    };
    let apple_mobile = has("iPhone") || has("iPad") || has("iPod");
    let os = if has("Android") {
        "android"
    } else if apple_mobile {
        "ios"
    } else if has("Windows") {
        "windows"
    } else if has("Mac OS X") {
        "macos"
    } else if has("CrOS") {
        "chromeos"
    } else if has("Linux") {
        "linux"
    } else {
        "other"
    };
    let device = if has("iPad") || (has("Android") && !has("Mobile")) {
        "tablet"
    } else if has("iPhone") || has("iPod") || has("Mobile") {
        "mobile"
    } else {
        "desktop"
    };
    (browser, os, device)
}

async fn play_session(
    State(state): State<AppState>,
    headers: HeaderMap,
    payload: Result<Json<PlaySessionReport>, JsonRejection>,
) -> AppResult<StatusCode> {
    let report = body(payload)?;
    let valid_label = crate::logging::valid_label;
    let valid = report.session_id.get_version_num() == 4
        && report.visitor_id.get_version_num() == 4
        && report.active_ms <= PLAY_SESSION_MAX_MS
        && valid_label(&report.entry_screen, 48)
        && valid_label(&report.screen, 48)
        && report.screens.len() <= 32
        && report
            .screens
            .iter()
            .all(|(screen, ms)| valid_label(screen, 48) && *ms <= PLAY_SESSION_MAX_MS)
        && report
            .locale
            .as_ref()
            .is_none_or(|locale| valid_label(locale, 8));
    if !valid {
        return Err(AppError::Invalid("Play session report is invalid"));
    }
    let agent = headers
        .get(header::USER_AGENT)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    let (browser, os, device) = classify_user_agent(agent);
    state
        .data
        .record_play_session(&PlaySession {
            id: report.session_id,
            visitor_id: report.visitor_id,
            active_ms: report.active_ms as i32,
            entry_screen: report.entry_screen,
            last_screen: report.screen,
            screens: json!(report.screens),
            browser,
            os,
            device,
            locale: report.locale,
        })
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
fn usage_visitor(headers: &HeaderMap) -> Option<Uuid> {
    headers
        .get("x-usage-visitor")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| Uuid::parse_str(value).ok())
        .filter(|id| id.get_version_num() == 4)
}
pub(crate) fn record_activity(state: &AppState, visitor_id: Option<Uuid>) {
    if let Some(visitor_id) = visitor_id.filter(|id| id.get_version_num() == 4) {
        let data = state.data.clone();
        // shortcut: a shutdown can drop this detached write; use a bounded queue if exact capture becomes necessary.
        tokio::spawn(async move {
            if let Err(error) = data.record_activity(visitor_id).await {
                tracing::warn!(event = "usage.record_failed", error = %error);
            }
        });
    }
}
pub fn instance(headers: &HeaderMap) -> AppResult<Option<Uuid>> {
    headers
        .get("x-room-instance")
        .map(|h| {
            h.to_str()
                .ok()
                .and_then(|v| Uuid::parse_str(v).ok())
                .ok_or(AppError::Invalid("Invalid room instance"))
        })
        .transpose()
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Identity {
    player_id: String,
    session_id: String,
}
async fn apply(
    state: AppState,
    code: String,
    headers: HeaderMap,
    identity: Identity,
    command: GameCommand,
    expected: Option<u64>,
) -> AppResult<Json<Value>> {
    validate_player_id(&identity.player_id)?;
    let visitor_id = matches!(&command, GameCommand::Join { .. })
        .then(|| usage_visitor(&headers))
        .flatten();
    let session = session_hash(&identity.session_id)?;
    let id = state
        .rooms
        .resolve(&normalize_code(&code)?, instance(&headers)?)
        .await?;
    let value = state
        .rooms
        .request(
            id,
            Operation::Command {
                player: Some(identity.player_id),
                session,
                id: command_id(&headers)?,
                expected,
                command,
                request_hash: None,
            },
        )
        .await?;
    record_activity(&state, visitor_id);
    Ok(success(value))
}
/// The address a per-address room cap may be charged to. A private or loopback address is local
/// play or a proxy missing from RUST_API_TRUSTED_PROXIES, where one address stands for every
/// player, so the cap is not applied to it.
fn room_creator(state: &AppState, peer: SocketAddr, headers: &HeaderMap) -> Option<IpAddr> {
    let ip = client_ip(peer.ip(), headers, &state.trusted_proxies);
    let shared = match ip {
        IpAddr::V4(ip) => {
            ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_unspecified()
                // Carrier-grade NAT range 100.64.0.0/10, also used by overlay networks.
                || (ip.octets()[0] == 100 && ip.octets()[1] & 0xC0 == 64)
        }
        IpAddr::V6(ip) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
        }
    };
    (!shared).then_some(ip)
}
async fn create(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    value: Result<Json<CreateRoom>, JsonRejection>,
) -> AppResult<Json<Value>> {
    if revision(&headers)? != 0 {
        return Err(AppError::Invalid("Create revision must be zero"));
    }
    let visitor_id = usage_visitor(&headers);
    let value = state
        .rooms
        .create(
            body(value)?.normalize()?,
            command_id(&headers)?,
            room_creator(&state, peer, &headers),
        )
        .await?;
    record_activity(&state, visitor_id);
    Ok(success(value))
}
async fn public_rooms(State(state): State<AppState>) -> AppResult<Json<Value>> {
    Ok(success(state.rooms.public_rooms().await?))
}
async fn quick_play(
    State(state): State<AppState>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    value: Result<Json<CreateRoom>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let visitor_id = usage_visitor(&headers);
    let value = state
        .rooms
        .quick_play(
            body(value)?.normalize()?,
            command_id(&headers)?,
            room_creator(&state, peer, &headers),
        )
        .await?;
    record_activity(&state, visitor_id);
    Ok(success(value))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadQuery {
    after_revision: Option<u64>,
}
async fn snapshot(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    Query(query): Query<ReadQuery>,
) -> AppResult<Json<Value>> {
    let requester = match (headers.get("x-player-id"), headers.get("x-session-id")) {
        (Some(player), Some(session)) => {
            let player = player.to_str().map_err(|_| AppError::Forbidden)?;
            validate_player_id(player)?;
            let session = session.to_str().map_err(|_| AppError::Forbidden)?;
            Some((player.to_owned(), session_hash(session)?))
        }
        (None, None) => None,
        _ => return Err(AppError::Forbidden),
    };
    let id = state
        .rooms
        .resolve(&normalize_code(&code)?, instance(&headers)?)
        .await?;
    Ok(success(
        state
            .rooms
            .request(
                id,
                Operation::ReadSnapshot {
                    after: query.after_revision,
                    requester,
                },
            )
            .await?,
    ))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct JoinBody {
    player_id: String,
    session_id: String,
    display_name: Option<String>,
}
async fn join(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    value: Result<Json<JoinBody>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let b = body(value)?;
    let expected = optional_revision(&headers)?;
    let name = normalize_name(b.display_name.as_deref().unwrap_or("플레이어"))?;
    apply(
        state,
        code,
        headers,
        Identity {
            player_id: b.player_id,
            session_id: b.session_id,
        },
        GameCommand::Join { display_name: name },
        expected,
    )
    .await
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadyBody {
    player_id: String,
    session_id: String,
    ready: bool,
    round_index: Option<u8>,
}
async fn set_ready(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    value: Result<Json<ReadyBody>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let b = body(value)?;
    let expected = revision(&headers)?;
    apply(
        state,
        code,
        headers,
        Identity {
            player_id: b.player_id,
            session_id: b.session_id,
        },
        GameCommand::Ready {
            ready: b.ready,
            round_index: b.round_index,
        },
        Some(expected),
    )
    .await
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RoundBody {
    player_id: String,
    session_id: String,
    round_index: u8,
}
async fn round_ready(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    value: Result<Json<RoundBody>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let b = body(value)?;
    if !(1..=3).contains(&b.round_index) {
        return Err(AppError::Invalid("Invalid round"));
    }
    apply(
        state,
        code,
        headers,
        Identity {
            player_id: b.player_id,
            session_id: b.session_id,
        },
        GameCommand::RoundReady {
            round_index: b.round_index,
        },
        None,
    )
    .await
}
async fn start(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    value: Result<Json<Identity>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let expected = revision(&headers)?;
    apply(
        state,
        code,
        headers,
        body(value)?,
        GameCommand::Start,
        Some(expected),
    )
    .await
}
async fn add_ai(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    value: Result<Json<Identity>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let expected = revision(&headers)?;
    apply(
        state,
        code,
        headers,
        body(value)?,
        GameCommand::AddAi,
        Some(expected),
    )
    .await
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AiDifficultyBody {
    player_id: String,
    session_id: String,
    difficulty: AiDifficulty,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AiFillBody {
    player_id: String,
    session_id: String,
    enabled: bool,
}
async fn set_ai_fill(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    value: Result<Json<AiFillBody>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let expected = revision(&headers)?;
    let body = body(value)?;
    apply(
        state,
        code,
        headers,
        Identity {
            player_id: body.player_id,
            session_id: body.session_id,
        },
        GameCommand::SetAiFill {
            enabled: body.enabled,
        },
        Some(expected),
    )
    .await
}
async fn set_ai_difficulty(
    State(state): State<AppState>,
    Path((code, ai_player)): Path<(String, String)>,
    headers: HeaderMap,
    value: Result<Json<AiDifficultyBody>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let expected = revision(&headers)?;
    let body = body(value)?;
    apply(
        state,
        code,
        headers,
        Identity {
            player_id: body.player_id,
            session_id: body.session_id,
        },
        GameCommand::SetAiDifficulty {
            player_id: ai_player,
            difficulty: body.difficulty,
        },
        Some(expected),
    )
    .await
}
async fn remove_ai(
    State(state): State<AppState>,
    Path((code, player)): Path<(String, String)>,
    headers: HeaderMap,
    value: Result<Json<Identity>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let expected = revision(&headers)?;
    apply(
        state,
        code,
        headers,
        body(value)?,
        GameCommand::RemoveAi { player_id: player },
        Some(expected),
    )
    .await
}
async fn leave(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    value: Result<Json<Identity>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let expected = revision(&headers)?;
    apply(
        state,
        code,
        headers,
        body(value)?,
        GameCommand::Leave,
        Some(expected),
    )
    .await
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PartyBody {
    player_id: String,
    session_id: String,
    display_name: Option<String>,
    competitive_party: Value,
    progression_match_id: Option<Uuid>,
}
async fn party(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
    value: Result<Json<PartyBody>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let b = body(value)?;
    if let Some(name) = &b.display_name {
        normalize_name(name)?;
    }
    let expected = revision(&headers)?;
    apply(
        state,
        code,
        headers,
        Identity {
            player_id: b.player_id,
            session_id: b.session_id,
        },
        GameCommand::Party {
            party: b.competitive_party,
            progression_match_id: b.progression_match_id,
        },
        Some(expected),
    )
    .await
}
async fn progression_party(
    State(state): State<AppState>,
    Path((code, battle)): Path<(String, Uuid)>,
    headers: HeaderMap,
) -> AppResult<Json<Value>> {
    let player = headers
        .get("x-player-id")
        .and_then(|value| value.to_str().ok())
        .ok_or(AppError::Forbidden)?;
    validate_player_id(player)?;
    let session = headers
        .get("x-session-id")
        .and_then(|value| value.to_str().ok())
        .ok_or(AppError::Forbidden)?;
    let id = state
        .rooms
        .resolve(&normalize_code(&code)?, instance(&headers)?)
        .await?;
    Ok(success(
        state
            .rooms
            .request(
                id,
                Operation::ReadProgression {
                    player: player.to_owned(),
                    session: session_hash(session)?,
                    match_id: battle,
                },
            )
            .await?,
    ))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ActionBody {
    session_id: String,
    assignment_revision: u64,
    turn: u64,
    client_command_id: String,
    action: Value,
}
async fn action(
    State(state): State<AppState>,
    Path((code, battle)): Path<(String, Uuid)>,
    headers: HeaderMap,
    value: Result<Json<ActionBody>, JsonRejection>,
) -> AppResult<Json<Value>> {
    let b = body(value)?;
    let session = session_hash(&b.session_id)?;
    if b.client_command_id.is_empty()
        || b.client_command_id.len() > 160
        || !b.client_command_id.is_ascii()
    {
        return Err(AppError::Invalid("Invalid action command ID"));
    }
    let id = state
        .rooms
        .resolve(&normalize_code(&code)?, instance(&headers)?)
        .await?;
    Ok(success(
        state
            .rooms
            .request(
                id,
                Operation::Command {
                    // The actor maps the session to its participant from the state it already holds.
                    player: None,
                    session,
                    id: b.client_command_id,
                    expected: None,
                    command: GameCommand::Action {
                        match_id: battle,
                        assignment_revision: b.assignment_revision,
                        turn: b.turn,
                        action: b.action,
                    },
                    request_hash: None,
                },
            )
            .await?,
    ))
}
/// The success envelope was serialized once at startup; each request shares those bytes.
async fn rom(State(state): State<AppState>) -> Response {
    (
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/json"),
        )],
        state.data.rom_response(),
    )
        .into_response()
}
async fn account_disabled() -> AppError {
    AppError::AccountDisabled
}
