//! League 도감: per-account log of species seen and caught.
//!
//! The log is cumulative per account and never tied to a season, so no season or reset path
//! touches it. Gameplay hooks call [`note`] after their transaction commits: a failed record is
//! logged and dropped so it can never change the outcome of a mint, badge battle or entry. Later
//! badge battles and entries re-record the party, which heals most missed entries.

use super::{
    League, db,
    error::{LeagueError, Result},
    growth::growth_store,
    limiter::Kind,
    routes::user,
};
use crate::http::{AppState, success};
use axum::{
    Extension, Json, Router,
    extract::{State, rejection::JsonRejection},
    http::HeaderMap,
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::Arc;
use tokio_postgres::GenericClient;
use uuid::Uuid;

pub const SPECIES_TOTAL: i16 = 493;
const SEEN_BATCH_MAX: usize = 20;

#[derive(Clone, Copy)]
pub enum Mark {
    Seen,
    Caught,
}
impl Mark {
    fn as_str(self) -> &'static str {
        match self {
            Self::Seen => "seen",
            Self::Caught => "caught",
        }
    }
}
/// Stored in `seen_source`/`caught_source`; the migration's CHECK lists the same values.
#[derive(Clone, Copy)]
pub enum Source {
    Wild,
    Badge,
    Attempt,
    Starter,
    Capture,
    Party,
}
impl Source {
    fn as_str(self) -> &'static str {
        match self {
            Self::Wild => "wild",
            Self::Badge => "badge",
            Self::Attempt => "attempt",
            Self::Starter => "starter",
            Self::Capture => "capture",
            Self::Party => "party",
        }
    }
}

/// Species ids of a party/composition `members` array, skipping anything malformed.
pub fn member_species(members: &Value) -> Vec<i16> {
    members
        .as_array()
        .map(|members| {
            members
                .iter()
                .filter_map(|m| m["speciesId"].as_i64())
                .filter_map(|id| i16::try_from(id).ok())
                .collect()
        })
        .unwrap_or_default()
}

/// `{speciesId, individualValues}` of every Pokémon in the party and box of an uploaded save,
/// skipping anything malformed.
fn saved_mons(save: &Value) -> Vec<Value> {
    let Some(players) = save["game"]["playersById"].as_object() else {
        return Vec::new();
    };
    players
        .values()
        .flat_map(|player| {
            let party = player["party"].as_array().into_iter().flatten();
            let boxed = player["pokemonBox"].as_array().into_iter().flatten();
            party.map(|slot| &slot["pokemon"]).chain(boxed)
        })
        .filter(|mon| {
            mon["speciesId"]
                .as_i64()
                .is_some_and(|id| (1..=i64::from(SPECIES_TOTAL)).contains(&id))
                && mon["individualValues"].is_object()
        })
        .map(|mon| json!({"speciesId":mon["speciesId"],"individualValues":mon["individualValues"]}))
        .collect()
}

/// Records evolved Pokémon of an accepted save as caught, after its commit and best-effort like
/// [`note`]. Evolution happens in the browser, so the species is the browser's word; only Pokémon
/// this run minted count, matched by their individual values, which are unique within a run. Every
/// save checks again, so a failed record heals with the next one.
pub async fn note_evolved<C: GenericClient + Sync>(c: &C, user: Uuid, run: Uuid, save: &Value) {
    let mons = Value::Array(saved_mons(save));
    let evolved = async {
        let rows = c
            .query(
                "SELECT DISTINCT (e->>'speciesId')::smallint AS species_id
                 FROM jsonb_array_elements($2::jsonb) AS e
                 JOIN poke_lounge_league_mon m
                   ON m.run_id=$1 AND m.individual_values=e->'individualValues'
                 WHERE m.species_id<>(e->>'speciesId')::smallint
                   AND NOT EXISTS (SELECT 1 FROM poke_lounge_league_dex d
                     WHERE d.user_id=$3 AND d.species_id=(e->>'speciesId')::smallint
                       AND d.caught_at IS NOT NULL)",
                &[&run, &mons, &user],
            )
            .await?;
        rows.into_iter()
            .map(|r| r.try_get("species_id").map_err(LeagueError::from))
            .collect::<Result<Vec<i16>>>()
    }
    .await;
    match evolved {
        Ok(species) => note(c, user, &species, Mark::Caught, Source::Party).await,
        Err(error) => tracing::warn!(
            event = "league.dex_record_failed",
            mark = Mark::Caught.as_str(),
            source = Source::Party.as_str(),
            code = error.code
        ),
    }
}

/// One multi-row upsert. Seen never overwrites an existing row; caught only fills a missing
/// `caught_at`, so nothing is downgraded and the earliest timestamps stay. Returns how many
/// species became newly seen (for `Seen`) or newly caught (for `Caught`).
pub async fn record<C: GenericClient + Sync>(
    c: &C,
    user: Uuid,
    species: &[i16],
    mark: Mark,
    source: Source,
) -> Result<u64> {
    let mut ids: Vec<i16> = species
        .iter()
        .copied()
        .filter(|id| (1..=SPECIES_TOTAL).contains(id))
        .collect();
    // Sorted ids keep row-lock order stable between concurrent upserts for one account.
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() {
        return Ok(0);
    }
    let caught = matches!(mark, Mark::Caught);
    let rows = c
        .query(
            "INSERT INTO poke_lounge_league_dex AS d (user_id,species_id,seen_at,seen_source,caught_at,caught_source)
             SELECT $1::uuid,s,now(),$3::varchar,CASE WHEN $4::boolean THEN now() END,CASE WHEN $4::boolean THEN $3::varchar END FROM unnest($2::smallint[]) AS s
             ON CONFLICT (user_id,species_id) DO UPDATE
               SET caught_at=GREATEST(d.seen_at,EXCLUDED.caught_at),caught_source=EXCLUDED.caught_source
               WHERE d.caught_at IS NULL AND EXCLUDED.caught_at IS NOT NULL
             RETURNING species_id",
            &[&user, &ids, &source.as_str(), &caught],
        )
        .await?;
    let added = rows.len() as u64;
    if added > 0 {
        tracing::info!(
            event = "league.dex_recorded",
            mark = mark.as_str(),
            source = source.as_str(),
            requested = ids.len(),
            added
        );
    }
    Ok(added)
}

/// Best-effort [`record`] for gameplay hooks after their commit. Never returns an error.
pub async fn note<C: GenericClient + Sync>(
    c: &C,
    user: Uuid,
    species: &[i16],
    mark: Mark,
    source: Source,
) {
    if let Err(error) = record(c, user, species, mark, source).await {
        tracing::warn!(
            event = "league.dex_record_failed",
            mark = mark.as_str(),
            source = source.as_str(),
            code = error.code
        );
    }
}

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/league/v1/dex", get(list))
        .route("/league/v1/dex/seen", post(seen))
}
async fn list(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Read).await?;
    Ok(success(db::retry(|| l.dex(user)).await?))
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Seen {
    run_id: Uuid,
    species_ids: Vec<i16>,
}
async fn seen(
    State(state): State<AppState>,
    Extension(l): Extension<Arc<League>>,
    headers: HeaderMap,
    input: std::result::Result<Json<Seen>, JsonRejection>,
) -> Result<Json<Value>> {
    let (user, _) = user(&state, &headers, &l, Kind::Dex).await?;
    let Json(b) = input.map_err(|_| LeagueError::new(422, "LEAGUE_INPUT_REJECTED"))?;
    if !(1..=SEEN_BATCH_MAX).contains(&b.species_ids.len())
        || b.species_ids
            .iter()
            .any(|id| !(1..=SPECIES_TOTAL).contains(id))
    {
        return Err(LeagueError::new(422, "LEAGUE_INPUT_REJECTED"));
    }
    let recorded = db::retry(|| l.dex_seen(user, b.run_id, &b.species_ids)).await?;
    Ok(success(json!({ "recorded": recorded })))
}

impl League {
    async fn dex(&self, user: Uuid) -> Result<Value> {
        let c = self.db.client().await?;
        let rows = c
            .query(
                "SELECT jsonb_build_object('speciesId',species_id,
                    'seenAtMs',(extract(epoch from seen_at)*1000)::bigint,
                    'caughtAtMs',(extract(epoch from caught_at)*1000)::bigint) AS value
                 FROM poke_lounge_league_dex WHERE user_id=$1 ORDER BY species_id",
                &[&user],
            )
            .await?;
        let entries = rows
            .into_iter()
            .map(|r| r.try_get::<_, Value>("value").map_err(LeagueError::from))
            .collect::<Result<Vec<_>>>()?;
        let caught = entries
            .iter()
            .filter(|e| !e["caughtAtMs"].is_null())
            .count();
        Ok(json!({
            "total": SPECIES_TOTAL,
            "seen": entries.len(),
            "caught": caught,
            "entries": entries,
        }))
    }
    async fn dex_seen(&self, user: Uuid, run: Uuid, species: &[i16]) -> Result<u64> {
        let c = self.db.client().await?;
        growth_store::check_open_run(&*c, run, user).await?;
        record(&*c, user, species, Mark::Seen, Source::Wild).await
    }
}
