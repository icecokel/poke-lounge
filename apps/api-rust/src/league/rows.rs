//! Season and run rows as JSON, shared by the attempt store and the growth store.

use super::error::{LeagueError, Result};
use serde_json::Value;
use tokio_postgres::{GenericClient, types::ToSql};

pub(super) const SEASON: &str = "SELECT to_jsonb(s)||jsonb_build_object('starts_ms',(extract(epoch from starts_at)*1000)::bigint,'closes_ms',CASE WHEN open_ended THEN NULL ELSE (extract(epoch from closes_at)*1000)::bigint END,'deadline_ms',CASE WHEN open_ended THEN NULL ELSE (extract(epoch from settle_deadline)*1000)::bigint END,'now_ms',(extract(epoch from now())*1000)::bigint) AS value FROM poke_lounge_league_season s";
pub(super) const RUN: &str = "SELECT to_jsonb(r)||jsonb_build_object('created_ms',(extract(epoch from created_at)*1000)::bigint,'now_ms',(extract(epoch from now())*1000)::bigint) AS value FROM poke_lounge_league_run r";

pub(super) async fn one<C: GenericClient + Sync>(
    client: &C,
    sql: &str,
    params: &[&(dyn ToSql + Sync)],
) -> Result<Option<Value>> {
    client
        .query_opt(sql, params)
        .await?
        .map(|r| r.try_get("value").map_err(LeagueError::from))
        .transpose()
}
/// The unsettled season, or the last settled one when none is open.
pub(super) async fn latest_season<C: GenericClient + Sync>(client: &C) -> Result<Option<Value>> {
    one(
        client,
        &format!("{SEASON} ORDER BY (settled_at IS NULL) DESC,id DESC LIMIT 1"),
        &[],
    )
    .await
}
pub(super) async fn season<C: GenericClient + Sync>(
    client: &C,
    id: i32,
    lock: &str,
) -> Result<Value> {
    one(client, &format!("{SEASON} WHERE id=$1 {lock}"), &[&id])
        .await?
        .ok_or_else(LeagueError::corrupt)
}
