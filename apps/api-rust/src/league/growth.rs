#[path = "growth_store.rs"]
pub(super) mod growth_store;
#[path = "profile.rs"]
pub(super) mod profile;
use super::{
    League, db,
    dex::SPECIES_TOTAL,
    error::{LeagueError, Result},
    limiter::Kind,
    routes::user,
};
use crate::http::{AppState, success};
use axum::{
    Extension, Json, Router,
    extract::{
        Path, State,
        rejection::{JsonRejection, PathRejection},
    },
    http::{HeaderMap, header},
    routing::{get, post, put},
};
use serde::Deserialize;
use serde_json::Value;
use std::{
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/league/v1/profile/nickname", put(nickname))
        .route("/league/v1/runs", post(start))
        .route("/league/v1/runs/{id}/save", get(load).put(save))
        .route("/league/v1/runs/{id}/mints", post(mint))
        .route("/league/v1/runs/{id}/badge-battles", post(badge_start))
        .route("/league/v1/badge-battles/{id}/result", post(badge_result))
        .route("/league/v1/runs/{id}/tutor-offers", post(tutor_offer))
        .route("/league/v1/tutor-offers/{id}/learn", post(tutor_learn))
}
fn body<T>(value: std::result::Result<Json<T>, JsonRejection>, code: &'static str) -> Result<T> {
    value
        .map(|Json(v)| v)
        .map_err(|_| LeagueError::new(422, code))
}
fn path(value: std::result::Result<Path<Uuid>, PathRejection>) -> Result<Uuid> {
    value
        .map(|Path(v)| v)
        .map_err(|_| LeagueError::new(404, "LEAGUE_NOT_FOUND"))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Nickname {
    nickname: String,
}
async fn nickname(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    input: std::result::Result<Json<Nickname>, JsonRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Growth).await?;
    let b = body(input, "LEAGUE_NICKNAME_INVALID")?;
    Ok(success(
        db::retry(|| profile::set_nickname(&l, user, &b.nickname)).await?,
    ))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Start {
    starter_species_id: i16,
    request_key: Uuid,
}
async fn start(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    input: std::result::Result<Json<Start>, JsonRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Growth).await?;
    let b = body(input, "LEAGUE_STARTER_INVALID")?;
    Ok(success(
        l.growth_start(user, b.starter_species_id, b.request_key)
            .await?,
    ))
}
async fn load(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    id: std::result::Result<Path<Uuid>, PathRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Read).await?;
    let id = path(id)?;
    Ok(success(db::retry(|| l.growth_save_get(user, id)).await?))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Save {
    base_rev: i32,
    data: Value,
}
fn save_trigger(headers: &HeaderMap) -> &'static str {
    match headers
        .get("x-league-save-trigger")
        .and_then(|v| v.to_str().ok())
    {
        Some("checkpoint") => "checkpoint",
        Some("hidden") => "hidden",
        Some("pagehide") => "pagehide",
        Some("freeze") => "freeze",
        Some("unmount") => "unmount",
        Some("retry") => "retry",
        Some("resolve") => "resolve",
        _ => "unknown",
    }
}

async fn save(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    id: std::result::Result<Path<Uuid>, PathRejection>,
    input: std::result::Result<Json<Save>, JsonRejection>,
) -> Result<Json<Value>> {
    let trigger = save_trigger(&headers);
    let header = |name: &str| headers.get(name).and_then(|value| value.to_str().ok());
    let body_size = header(header::CONTENT_LENGTH.as_str()).and_then(|v| v.parse::<usize>().ok());
    let (user, _) = user(&state, &headers, &l, Kind::Save).await.inspect_err(|error| {
        if let Ok(Path(id)) = &id {
            tracing::warn!(event="league.save_rejected",run=%id,code=error.code,size=body_size,trigger);
        }
    })?;
    let id = path(id)?;
    let b = body(input, "LEAGUE_SAVE_INVALID").inspect_err(|error| {
        tracing::warn!(event="league.save_rejected",run=%id,code=error.code,size=body_size,trigger);
    })?;
    let size = b.data.to_string().len();
    let base_rev = b.base_rev;
    let compressed = b.data["encoding"] == "gzip-base64";
    let client_number = |field: &str, name: &str| {
        if compressed {
            header(name).and_then(|v| v.parse::<i64>().ok())
        } else {
            b.data[field].as_i64()
        }
    };
    let writer = if compressed {
        header("x-league-save-writer")
    } else {
        b.data["writerId"].as_str()
    }
    .and_then(|v| v.get(..8))
    .filter(|v| v.bytes().all(|b| b.is_ascii_hexdigit()));
    match db::retry(|| l.growth_save_put(user, id, base_rev, &b.data, size)).await {
        Ok(result) => {
            let keepalive = header("x-league-save-keepalive") == Some("1");
            let client_rev = client_number("rev", "x-league-save-client-rev");
            let saved_at = client_number("savedAtMs", "x-league-save-client-saved-at");
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .ok()
                .and_then(|elapsed| i64::try_from(elapsed.as_millis()).ok());
            let client_skew_ms = now
                .zip(saved_at)
                .map(|(now, saved)| now.saturating_sub(saved));
            let dirty_age_ms =
                header("x-league-save-dirty-age-ms").and_then(|v| v.parse::<u64>().ok());
            let rev = result["rev"].as_i64();
            tracing::info!(event="league.save",run=%id,rev,size,base_rev,client_rev,trigger,keepalive,client_skew_ms,writer,dirty_age_ms);
            Ok(success(result))
        }
        Err(error) => {
            if error.code == "LEAGUE_SAVE_CONFLICT" {
                let current_rev = error.detail["rev"].as_i64().unwrap_or(0);
                tracing::warn!(event="league.save_conflict",run=%id,base_rev,current_rev,trigger,writer);
            } else {
                tracing::warn!(event="league.save_rejected",run=%id,code=error.code,size,trigger);
            }
            Err(error)
        }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Mint {
    species_id: i16,
    level: i16,
    /// What the player saw in the wild battle. Older web versions do not send it.
    gender: Option<WildGender>,
    request_key: Uuid,
}
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WildGender {
    Male,
    Female,
    Genderless,
}
async fn mint(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    id: std::result::Result<Path<Uuid>, PathRejection>,
    input: std::result::Result<Json<Mint>, JsonRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Mint).await?;
    let id = path(id)?;
    let b = body(input, "LEAGUE_MINT_REJECTED")?;
    if !(1..=SPECIES_TOTAL).contains(&b.species_id) || !(1..=100).contains(&b.level) {
        return Err(LeagueError::new(422, "LEAGUE_MINT_REJECTED"));
    }
    Ok(success(
        db::retry(|| l.growth_mint(user, id, b.species_id, b.level, b.gender, b.request_key))
            .await?,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BadgeStart {
    party: Value,
    request_key: Uuid,
}
async fn badge_start(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    id: std::result::Result<Path<Uuid>, PathRejection>,
    input: std::result::Result<Json<BadgeStart>, JsonRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Badge).await?;
    let id = path(id)?;
    let b = body(input, "LEAGUE_PARTY_INVALID")?;
    Ok(success(
        db::retry(|| l.growth_badge_start(user, id, b.request_key, &b.party)).await?,
    ))
}
async fn badge_result(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    id: std::result::Result<Path<Uuid>, PathRejection>,
    input: std::result::Result<Json<Value>, JsonRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Badge).await?;
    let id = path(id)?;
    let b = body(input, "LEAGUE_INPUT_REJECTED")?;
    Ok(success(l.growth_badge_result(user, id, &b).await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TutorOfferClaim {
    mon_id: Uuid,
    species_id: i16,
    level: i16,
    move_ids: Vec<i16>,
}

async fn tutor_offer(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    id: std::result::Result<Path<Uuid>, PathRejection>,
    input: std::result::Result<Json<TutorOfferClaim>, JsonRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Badge).await?;
    let id = path(id)?;
    let b = body(input, "LEAGUE_PARTY_INVALID")?;
    if !(1..=SPECIES_TOTAL).contains(&b.species_id)
        || !(1..=100).contains(&b.level)
        || !(1..=4).contains(&b.move_ids.len())
        || b.move_ids.iter().any(|id| !(1..=467).contains(id))
    {
        return Err(LeagueError::new(422, "LEAGUE_PARTY_INVALID"));
    }
    Ok(success(
        db::retry(|| l.growth_tutor_offer(user, id, &b)).await?,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TutorLearn {
    move_id: i16,
    forget_move_id: Option<i16>,
}

async fn tutor_learn(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    id: std::result::Result<Path<Uuid>, PathRejection>,
    input: std::result::Result<Json<TutorLearn>, JsonRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Badge).await?;
    let id = path(id)?;
    let b = body(input, "LEAGUE_PARTY_INVALID")?;
    if b.forget_move_id.is_some_and(|id| !(1..=467).contains(&id)) {
        return Err(LeagueError::new(422, "LEAGUE_PARTY_INVALID"));
    }
    Ok(success(
        db::retry(|| l.growth_tutor_learn(user, id, b.move_id, b.forget_move_id)).await?,
    ))
}
