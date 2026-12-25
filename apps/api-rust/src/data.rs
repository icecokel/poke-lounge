use crate::{
    config::IO_TIMEOUT,
    error::{AppError, AppResult},
    repository::hash_bytes,
};
use axum::body::Bytes;
use serde_json::{Value, json};
use std::sync::Arc;
use tokio::sync::Mutex;
use tokio_postgres::{Client, GenericClient, NoTls};
use uuid::Uuid;
const ROM_SHA1: &str = "5834fb3a2d751c48501d47d6a56898d7af6ccf9e";
const KEYS: [&str; 4] = [
    "pokemon-data",
    "item-data",
    "level-up-move-table",
    "growth-table",
];
/// A message a player sent from an error screen.
pub struct BugReport {
    pub id: Uuid,
    pub message: String,
    pub source: String,
    pub user_code: Option<String>,
    pub error_text: Option<String>,
    pub visitor_id: Option<Uuid>,
    pub release: Option<String>,
    pub browser: &'static str,
    pub os: &'static str,
    pub device: &'static str,
    pub locale: Option<String>,
    pub context: Value,
}

/// One browser tab session as reported by the web client.
pub struct PlaySession {
    pub id: Uuid,
    pub visitor_id: Uuid,
    pub active_ms: i32,
    pub entry_screen: String,
    pub last_screen: String,
    pub screens: Value,
    pub browser: &'static str,
    pub os: &'static str,
    pub device: &'static str,
    pub locale: Option<String>,
}

#[derive(Clone)]
pub struct Data {
    config: Arc<tokio_postgres::Config>,
    client: Arc<Mutex<Option<Arc<Client>>>>,
    /// The whole `GET /poke-lounge/rom-data` body, serialized once; cloning only bumps a refcount.
    rom_response: Bytes,
}
impl Data {
    pub async fn connect(config: tokio_postgres::Config) -> AppResult<Self> {
        let mut data = Self {
            config: Arc::new(config),
            client: Arc::new(Mutex::new(None)),
            rom_response: Bytes::new(),
        };
        let rows=data.client().await?.query("SELECT document_key,schema_version::int AS schema_version,rom_sha1,content_sha256,payload FROM poke_lounge_rom_document ORDER BY document_key",&[]).await?;
        let mut documents = std::collections::BTreeMap::new();
        for row in rows {
            let key: String = row.try_get("document_key")?;
            let version: i32 = row.try_get("schema_version")?;
            let rom: String = row.try_get("rom_sha1")?;
            let hash: String = row.try_get("content_sha256")?;
            let payload: Value = row.try_get("payload")?;
            if !KEYS.contains(&key.as_str())
                || version != 1
                || rom != ROM_SHA1
                || payload["version"] != 1
                || payload["source"]["romSha1"] != ROM_SHA1
                || hash_bytes(canonical_rom_json(&payload)?.as_bytes()) != hash
            {
                return Err(AppError::Configuration(
                    "ROM document integrity check failed",
                ));
            }
            if documents.insert(key.clone(),json!({"documentKey":key,"schemaVersion":version,"romSha1":rom,"contentSha256":hash,"payload":payload})).is_some(){return Err(AppError::Configuration("Duplicate ROM document"));}
        }
        if KEYS.iter().any(|key| !documents.contains_key(*key)) {
            return Err(AppError::Configuration("Required ROM document missing"));
        }
        let rom =
            json!({"documents":KEYS.iter().map(|key|documents[*key].clone()).collect::<Vec<_>>()});
        // Same envelope as `http::success`.
        data.rom_response = Bytes::from(serde_json::to_vec(&json!({"success":true,"data":rom}))?);
        Ok(data)
    }
    async fn client(&self) -> AppResult<Arc<Client>> {
        let mut guard = self.client.lock().await;
        if let Some(client) = guard.as_ref().filter(|c| !c.is_closed()) {
            return Ok(client.clone());
        }
        let (client, connection) = tokio::time::timeout(IO_TIMEOUT, self.config.connect(NoTls))
            .await
            .map_err(|_| {
                tracing::error!(event = "database.connect_timeout", timeout_ms = IO_TIMEOUT.as_millis() as u64);
                AppError::Unavailable
            })?
            .map_err(|error| {
                let error = AppError::from(error);
                tracing::error!(event = "database.connect_failed", detail = ?error.detail(), db_code = ?error.db_code());
                error
            })?;
        tokio::spawn(async move {
            if let Err(error) = connection.await {
                let error = AppError::from(error);
                tracing::warn!(event = "database.connection_closed", detail = ?error.detail(), db_code = ?error.db_code());
            }
        });
        let client = Arc::new(client);
        *guard = Some(client.clone());
        Ok(client)
    }
    pub async fn ready(&self) -> AppResult<()> {
        self.client().await?.simple_query("SELECT 1").await?;
        Ok(())
    }
    pub fn rom_response(&self) -> Bytes {
        self.rom_response.clone()
    }
    pub async fn record_activity(&self, visitor_id: Uuid) -> AppResult<()> {
        let visitor_hash = hash_bytes(visitor_id.as_bytes());
        self.client().await?.execute(
            "INSERT INTO poke_lounge_active_visitor (activity_date, visitor_hash) VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, $1) ON CONFLICT DO NOTHING",
            &[&visitor_hash],
        ).await?;
        Ok(())
    }
    /// Stores a player's bug report; a resend of the same report is ignored.
    pub async fn record_bug_report(&self, report: &BugReport) -> AppResult<()> {
        let visitor_hash = report.visitor_id.map(|id| hash_bytes(id.as_bytes()));
        self.client().await?.execute(
            r#"
INSERT INTO poke_lounge_bug_report
 (id, message, source, user_code, error_text, visitor_hash, release, browser, os, device, locale, context)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
ON CONFLICT (id) DO NOTHING"#,
            &[
                &report.id,
                &report.message,
                &report.source,
                &report.user_code,
                &report.error_text,
                &visitor_hash,
                &report.release,
                &report.browser,
                &report.os,
                &report.device,
                &report.locale,
                &report.context,
            ],
        ).await?;
        Ok(())
    }
    /// Upserts one browser tab session; a later report from the same tab replaces its totals.
    pub async fn record_play_session(&self, session: &PlaySession) -> AppResult<()> {
        let visitor_hash = hash_bytes(session.visitor_id.as_bytes());
        self.client().await?.execute(
            r#"
INSERT INTO poke_lounge_play_session AS s
 (id, visitor_hash, active_ms, entry_screen, last_screen, screens, browser, os, device, locale)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
ON CONFLICT (id) DO UPDATE SET last_seen_at=now(), active_ms=GREATEST(s.active_ms, EXCLUDED.active_ms),
 last_screen=EXCLUDED.last_screen, screens=EXCLUDED.screens
WHERE s.visitor_hash=EXCLUDED.visitor_hash"#,
            &[
                &session.id,
                &visitor_hash,
                &session.active_ms,
                &session.entry_screen,
                &session.last_screen,
                &session.screens,
                &session.browser,
                &session.os,
                &session.device,
                &session.locale,
            ],
        ).await?;
        Ok(())
    }
    pub async fn cleanup(&self) -> AppResult<()> {
        let client = self.client().await?;
        client
            .execute(
                "DELETE FROM poke_lounge_auth_session WHERE expires_at < now()",
                &[],
            )
            .await?;
        client.execute(
            "DELETE FROM poke_lounge_guest_creation WHERE created_at <= now() - interval '1 hour'",
            &[],
        ).await?;
        client.execute(
            "DELETE FROM poke_lounge_guest_resume_failure WHERE created_at <= now() - interval '1 hour'",
            &[],
        ).await?;
        Ok(())
    }
    /// Finds or creates the user linked to a provider account and refreshes its display name.
    pub async fn upsert_identity_user(
        &self,
        provider: &str,
        provider_user_id: &str,
        display_name: &str,
    ) -> AppResult<Uuid> {
        let row = self.client().await?.query_one(r#"
WITH found AS (
 SELECT user_id FROM poke_lounge_user_identity WHERE provider=$1 AND provider_user_id=$2
), created AS (
 INSERT INTO poke_lounge_user (id, display_name) SELECT $3, $4 WHERE NOT EXISTS (SELECT 1 FROM found) RETURNING id
), linked AS (
 INSERT INTO poke_lounge_user_identity (provider, provider_user_id, user_id) SELECT $1, $2, id FROM created RETURNING user_id
), renamed AS (
 UPDATE poke_lounge_user SET display_name=$4, updated_at=now() WHERE id IN (SELECT user_id FROM found)
)
SELECT user_id FROM found UNION ALL SELECT user_id FROM linked
"#, &[&provider, &provider_user_id, &Uuid::new_v4(), &display_name]).await?;
        Ok(row.try_get("user_id")?)
    }
    pub async fn create_session(&self, token_hash: &str, user_id: Uuid) -> AppResult<()> {
        let client = self.client().await?;
        insert_session(&*client, token_hash, user_id).await?;
        Ok(())
    }
    pub async fn session_user(&self, token_hash: &str) -> AppResult<Option<(Uuid, String, bool)>> {
        let row = self.client().await?.query_opt(
            "SELECT u.id, u.display_name, u.is_guest FROM poke_lounge_auth_session s JOIN poke_lounge_user u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()",
            &[&token_hash],
        ).await?;
        row.map(|row| -> AppResult<_> {
            Ok((
                row.try_get("id")?,
                row.try_get("display_name")?,
                row.try_get("is_guest")?,
            ))
        })
        .transpose()
    }
    pub async fn delete_session(&self, token_hash: &str) -> AppResult<()> {
        self.client()
            .await?
            .execute(
                "DELETE FROM poke_lounge_auth_session WHERE token_hash = $1",
                &[&token_hash],
            )
            .await?;
        Ok(())
    }
}

/// `client` may be a plain connection or the caller's open transaction.
pub(crate) async fn insert_session<C: GenericClient + Sync>(
    client: &C,
    token_hash: &str,
    user_id: Uuid,
) -> Result<(), tokio_postgres::Error> {
    // Keep in step with SESSION_MAX_AGE_S in auth.rs.
    client.execute(
        "INSERT INTO poke_lounge_auth_session (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '30 days')",
        &[&token_hash, &user_id],
    ).await?;
    Ok(())
}

// The existing importer uses JSON.stringify after sorting object properties.
// ECMAScript still enumerates array-index keys numerically before other keys.
// All four checked-in ROM documents contain integer numbers only; reject future
// floating-point payloads rather than silently hashing a different representation.
fn canonical_rom_json(value: &Value) -> AppResult<String> {
    fn index(key: &str) -> Option<u32> {
        let n = key.parse::<u32>().ok()?;
        (n < u32::MAX && n.to_string() == key).then_some(n)
    }
    match value {
        Value::Object(map) => {
            let mut keys = map.keys().collect::<Vec<_>>();
            keys.sort_by(|a, b| match (index(a), index(b)) {
                (Some(a), Some(b)) => a.cmp(&b),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => a.encode_utf16().cmp(b.encode_utf16()),
            });
            let fields = keys
                .into_iter()
                .map(|key| {
                    Ok(format!(
                        "{}:{}",
                        serde_json::to_string(key)?,
                        canonical_rom_json(&map[key])?
                    ))
                })
                .collect::<AppResult<Vec<_>>>()?;
            Ok(format!("{{{}}}", fields.join(",")))
        }
        Value::Array(values) => Ok(format!(
            "[{}]",
            values
                .iter()
                .map(canonical_rom_json)
                .collect::<AppResult<Vec<_>>>()?
                .join(",")
        )),
        Value::Number(number) if !number.is_i64() && !number.is_u64() => {
            Err(AppError::Configuration("ROM numbers must be integers"))
        }
        _ => Ok(serde_json::to_string(value)?),
    }
}
