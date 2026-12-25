use crate::{
    compute::{BattlePack, Compute, ENGINE_VERSION},
    error::{AppError, AppResult},
    repository::hash_bytes,
    tournament::{Bracket, BracketMatch, Entrant},
};
use rand::seq::SliceRandom;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

pub const SCHEMA_VERSION: u32 = 2;
// Must match packages/poke-lounge-battle/src/timing.ts ROUND_DURATION_OPTIONS_MS (pnpm check:rust-ts-constants).
pub const ROUND_DURATION_OPTIONS_MS: [u64; 3] = [90_000, 180_000, 300_000];
// Must match packages/poke-lounge-battle/src/timing.ts DEFAULT_ROUND_DURATION_MS (pnpm check:rust-ts-constants).
pub const DEFAULT_ROUND_DURATION_MS: u64 = 90_000;
// Must match packages/poke-lounge-battle/src/timing.ts ROUND_START_COUNTDOWN_MS (pnpm check:rust-ts-constants).
pub const ROUND_START_COUNTDOWN_MS: u64 = 3_000;
// Must match packages/poke-lounge-battle/src/competitive-ruleset-config.ts COMPETITIVE_RULESET_VERSION (pnpm check:rust-ts-constants).
pub const COMPETITIVE_RULESET_VERSION: u64 = 3;
// Must match packages/poke-lounge-battle/src/timing.ts POKE_LOUNGE_SESSION_MAX_LIFETIME_MS (pnpm check:rust-ts-constants).
pub const SESSION_MAX_MS: u64 = 7_200_000;
// Rust-only.
pub const LOBBY_MAX_MS: u64 = 600_000;
// Must match packages/poke-lounge-battle/src/timing.ts PARTICIPANT_DISCONNECT_GRACE_MS (pnpm check:rust-ts-constants).
pub const PRESENCE_LEASE_MS: u64 = 60_000;
// Must match packages/poke-lounge-battle/src/timing.ts POKE_LOUNGE_PENDING_PRESENCE_LEASE_MS (pnpm check:rust-ts-constants).
pub const ADMISSION_MS: u64 = 15_000;
// Rust-only.
pub const COMPLETED_RETENTION_MS: u64 = 15 * 60_000;
// Must match packages/poke-lounge-battle/src/timing.ts POKE_LOUNGE_FINISHED_ROOM_RETENTION_MS (pnpm check:rust-ts-constants).
pub const CLOSED_RETENTION_MS: u64 = 60_000;
// Must outlast apps/league-judge/src/protocol.ts QUEUE_TIMEOUT_MS + JOB_TIMEOUT_MS (pnpm check:rust-ts-constants).
pub const LEAGUE_JUDGE_REQUEST_TIMEOUT_MS: u64 = 8_000;
// Must match packages/poke-lounge-battle/src/timing.ts COMPETITIVE_TURN_DEADLINE_MS (pnpm check:rust-ts-constants).
pub const TURN_MS: u64 = 30_000;
// Must match packages/poke-lounge-battle/src/timing.ts TOURNAMENT_PROGRESSION_DEADLINE_MS (pnpm check:rust-ts-constants).
pub const TOURNAMENT_PROGRESSION_MS: u64 = 25_000;
// Must match packages/poke-lounge-battle/src/timing.ts TOURNAMENT_MOVE_CHOICE_WAIT_MAX_MS (pnpm check:rust-ts-constants).
pub const TOURNAMENT_MOVE_CHOICE_WAIT_MAX_MS: u64 = 40_000;
// Rust-only.
pub const AI_ONLY_TURN_READY_MS: u64 = 500;
// Must match packages/poke-lounge-battle/src/timing.ts TOURNAMENT_BRIEFING_DURATION_MS (pnpm check:rust-ts-constants).
pub const TOURNAMENT_BRIEFING_MS: u64 = 5_000;
// Must match packages/poke-lounge-battle/src/timing.ts TOURNAMENT_RESULT_DURATION_MS (pnpm check:rust-ts-constants).
pub const TOURNAMENT_RESULT_MS: u64 = 8_000;
// Rust-only. A match step that fails is retried with exponential backoff up to the cap, which is
// also the longest extra wait once an outage ends.
const MATCH_RETRY_BASE_MS: u64 = 500;
const MATCH_RETRY_MAX_MS: u64 = 8_000;
// Rust-only. Close an unplayable session once both limits pass rather than inventing a winner.
const MATCH_CLOSE_AFTER_FAILURES: u32 = 6;
const MATCH_CLOSE_AFTER_MS: u64 = 30_000;
const NOT_ENOUGH_PARTICIPANTS: &str = "not-enough-participants";
pub const TERMINAL_REASONS: [&str; 3] = ["faint", "forfeit", "timeout"];
pub const FIELD_MAP_KEY: &str = "town";
pub const DEFAULT_SPAWN_X: u64 = 624;
pub const DEFAULT_SPAWN_Y: u64 = 688;
pub const ROUND_SPAWN_BASE_X: u64 = 576;
pub const ROUND_SPAWN_BASE_Y: u64 = 448;
pub const ROUND_SPAWN_START_Y_OFFSET: u64 = 64;
pub const ROUND_SPAWN_STEP: u64 = 32;
pub const ROUND_SPAWN_COLUMNS: u64 = 4;
// Must match packages/poke-lounge-battle/src/tournament-bracket.ts TOURNAMENT_MAX_PARTICIPANT_COUNT (pnpm check:rust-ts-constants).
pub const MAX_PARTICIPANTS: usize = 8;
// Must match packages/poke-lounge-battle/src/tournament-bracket.ts GAME_ROUND_COUNT (pnpm check:rust-ts-constants).
pub const ROUND_COUNT: u8 = 3;
// Must match packages/poke-lounge-battle/src/tournament-bracket.ts TERMINAL_PROJECTION_PAGE_SIZE (pnpm check:rust-ts-constants).
pub const TERMINAL_PAGE_SIZE: usize = 8;
pub const MAX_COMMANDS: u64 = 16_384;
// Each game round runs one single-elimination bracket, which plays one match fewer than entrants.
const MAX_MATCHES: usize = ROUND_COUNT as usize * (MAX_PARTICIPANTS - 1);
pub const ROOM_CODE_ALPHABET: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const AI_DISPLAY_NAMES: [&str; 18] = [
    "반바지 꼬마 오성",
    "반바지 꼬마 강철",
    "반바지 꼬마 정수",
    "곤충채집소년 미키",
    "곤충채집소년 광일",
    "피크닉걸 은향",
    "캠프보이 고광",
    "낚시꾼 세형",
    "낚시꾼 주원",
    "낚시꾼 태명",
    "새조련사 선정",
    "등산가 스톰",
    "애호가클럽 동휘",
    "쌍둥이 아롱&다롱",
    "불놀이꾼 다인",
    "선원 시현",
    "저글러 죤",
    "피크닉걸 진미",
];

pub const ROUND_PHASE_WAITING: &str = "waiting";
pub const ROUND_PHASE_STARTED: &str = "round-started";
pub const ROUND_PHASE_TOURNAMENT: &str = "tournament";
pub const ROUND_PHASE_COMPLETED: &str = "completed";

// Keep this list in Status declaration order with serde's kebab-case spelling; checked against TS.
#[expect(dead_code, reason = "Read by scripts/check-rust-ts-constants.mjs")]
pub const ROOM_STATUSES: [&str; 5] = [
    "waiting",
    "round-started",
    "tournament",
    "completed",
    "closed",
];
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Status {
    Waiting,
    RoundStarted,
    Tournament,
    Completed,
    Closed,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum AiDifficulty {
    #[default]
    // Existing room snapshots may still contain the removed difficulty.
    #[serde(alias = "easy")]
    Normal,
    Hard,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RoomVisibility {
    #[default]
    Private,
    Public,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StarterMode {
    #[default]
    Classic,
    Random,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateRoom {
    pub session_id: String,
    pub player_id: String,
    #[serde(default)]
    pub display_name: Option<String>,
    #[serde(default)]
    pub room_code: Option<String>,
    #[serde(default)]
    pub round_duration_ms: Option<u64>,
    #[serde(default)]
    pub visibility: RoomVisibility,
    #[serde(default)]
    pub starter_mode: StarterMode,
    #[serde(default = "default_ai_fill_enabled")]
    pub ai_fill_enabled: bool,
}
fn default_ai_fill_enabled() -> bool {
    true
}
impl CreateRoom {
    pub fn normalize(mut self) -> AppResult<Self> {
        session_hash(&self.session_id)?;
        validate_player_id(&self.player_id)?;
        self.display_name = Some(normalize_name(
            self.display_name.as_deref().unwrap_or("플레이어"),
        )?);
        if let Some(code) = &self.room_code {
            self.room_code = Some(normalize_code(code)?);
        }
        if !ROUND_DURATION_OPTIONS_MS
            .contains(&self.round_duration_ms.unwrap_or(DEFAULT_ROUND_DURATION_MS))
        {
            return Err(AppError::Invalid("Invalid round duration"));
        }
        Ok(self)
    }
}
#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case")]
pub enum GameCommand {
    Join {
        display_name: String,
    },
    Ready {
        ready: bool,
        round_index: Option<u8>,
    },
    RoundReady {
        round_index: u8,
    },
    Start,
    AddAi,
    SetAiFill {
        enabled: bool,
    },
    SetAiDifficulty {
        player_id: String,
        difficulty: AiDifficulty,
    },
    RemoveAi {
        player_id: String,
    },
    Party {
        party: Value,
        #[serde(skip_serializing_if = "Option::is_none")]
        progression_match_id: Option<Uuid>,
    },
    Leave,
    Action {
        match_id: Uuid,
        assignment_revision: u64,
        turn: u64,
        action: Value,
    },
}
impl GameCommand {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Join { .. } => "join",
            Self::Ready { .. } => "ready",
            Self::RoundReady { .. } => "round-ready",
            Self::Start => "start",
            Self::AddAi => "add-ai",
            Self::SetAiFill { .. } => "set-ai-fill",
            Self::SetAiDifficulty { .. } => "set-ai-difficulty",
            Self::RemoveAi { .. } => "remove-ai",
            Self::Party { .. } => "party",
            Self::Leave => "leave",
            Self::Action { .. } => "action",
        }
    }
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Participant {
    pub player_id: String,
    pub display_name: String,
    pub session_hash: String,
    pub ai: bool,
    #[serde(default)]
    pub ai_difficulty: AiDifficulty,
    pub ready: bool,
    pub connected: bool,
    pub admitted: bool,
    pub disconnect_pending: bool,
    pub presence_until_ms: u64,
    pub joined_at_ms: u64,
    pub left_at_ms: Option<u64>,
}
impl Participant {
    pub fn human(input: &CreateRoom, now: u64) -> AppResult<Self> {
        Ok(Self {
            player_id: input.player_id.clone(),
            display_name: input
                .display_name
                .clone()
                .unwrap_or_else(|| "플레이어".into()),
            session_hash: session_hash(&input.session_id)?,
            ai: false,
            ai_difficulty: AiDifficulty::Normal,
            ready: true,
            connected: true,
            admitted: false,
            disconnect_pending: false,
            presence_until_ms: now + ADMISSION_MS,
            joined_at_ms: now,
            left_at_ms: None,
        })
    }
    fn mark_left(&mut self, now: u64) {
        self.connected = false;
        self.admitted = false;
        self.ready = false;
        self.left_at_ms = Some(now);
    }
    pub fn public(&self) -> Value {
        let mut value = json!({"playerId":self.player_id,"displayName":self.display_name,"controller":if self.ai {"ai"} else {"human"},"role":"participant","ready":self.ready,"connected":self.connected&&self.admitted,"joinedAtMs":self.joined_at_ms});
        if self.ai {
            value["aiDifficulty"] = json!(self.ai_difficulty);
        }
        if let Some(left) = self.left_at_ms {
            value["leftAtMs"] = json!(left);
        }
        value
    }
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Round {
    pub index: u8,
    pub phase: String,
    pub duration_ms: u64,
    pub started_at_ms: Option<u64>,
    pub ends_at_ms: Option<u64>,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Party {
    pub competitive_party: Value,
    #[serde(default)]
    pub roster: Value,
    pub updated_at_ms: u64,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PendingProgression {
    pub match_id: Uuid,
    pub previous_levels: BTreeMap<String, u64>,
    pub expires_at_ms: u64,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Match {
    pub match_id: Uuid,
    pub bracket_match_id: String,
    pub assignment_revision: u64,
    pub seed: String,
    pub players: [String; 2],
    pub pack: BattlePack,
    pub turn_started_at_ms: u64,
    pub actions: BTreeMap<String, Value>,
    pub terminal_event_id: Option<Uuid>,
    pub terminal_room_revision: Option<u64>,
    #[serde(default)]
    pub progression_ends_at_ms: Option<u64>,
}
struct MatchFault {
    failures: u32,
    execution_timeouts: u32,
    deterministic_failures: u32,
    first_deterministic_ms: u64,
    retry_at_ms: u64,
}
/// Retry state of the steps a room tick isolates. The room actor keeps it in memory; it is
/// deliberately not part of the stored room.
#[derive(Default)]
pub struct RoomFaults {
    /// Keyed by match ID and turn, or by bracket match ID before initialization.
    matches: FaultMap,
    /// Keyed by AI player ID.
    ai_steps: FaultMap,
}
#[derive(Default)]
struct FaultMap(BTreeMap<String, MatchFault>);
impl FaultMap {
    fn waiting(&self, key: &str, now: u64) -> bool {
        self.0.get(key).is_some_and(|fault| now < fault.retry_at_ms)
    }
    fn close_due(&self, key: &str, now: u64) -> bool {
        self.0.get(key).is_some_and(|fault| {
            fault.deterministic_failures >= MATCH_CLOSE_AFTER_FAILURES
                && now >= fault.first_deterministic_ms + MATCH_CLOSE_AFTER_MS
        })
    }
    /// Returns the consecutive failure count and whether this failure should be logged.
    fn record(&mut self, key: &str, now: u64, error: &AppError) -> (u32, bool) {
        let fault = self.0.entry(key.to_owned()).or_insert(MatchFault {
            failures: 0,
            execution_timeouts: 0,
            deterministic_failures: 0,
            first_deterministic_ms: now,
            retry_at_ms: now,
        });
        fault.failures = fault.failures.saturating_add(1);
        fault.execution_timeouts = if matches!(error, AppError::ComputeTimedOut) {
            fault.execution_timeouts.saturating_add(1)
        } else {
            0
        };
        let deterministic = error.deterministic() || fault.execution_timeouts >= 3;
        if deterministic {
            if fault.deterministic_failures == 0 {
                fault.first_deterministic_ms = now;
            }
            fault.deterministic_failures = fault.deterministic_failures.saturating_add(1);
        } else {
            fault.deterministic_failures = 0;
        }
        let delay = MATCH_RETRY_BASE_MS
            .saturating_mul(1 << (fault.failures - 1).min(16))
            .min(MATCH_RETRY_MAX_MS);
        fault.retry_at_ms = now + delay;
        // First failure, then about once a minute at the capped retry interval.
        (
            fault.failures,
            fault.failures == 1 || fault.failures.is_multiple_of(8),
        )
    }
    fn clear(&mut self, key: &str) {
        self.0.remove(key);
    }
}
impl BattlePack {
    fn compact_terminal_state(&mut self) {
        let compacted = (|| {
            let terminal = self
                .state
                .get("terminal")
                .filter(|value| !value.is_null())?;
            let turn = self.state.get("turn")?;
            let participant_ids = self.state.get("participantIds")?;
            let players = self.state.get("playersById")?.as_object()?;
            let players = players
                .iter()
                .map(|(id, player)| {
                    let team = player.get("team")?.as_array()?;
                    let team = team
                        .iter()
                        .map(|member| {
                            Some(json!({"slotIndex":member.get("slotIndex")?,
                                "previousLevel":member.get("previousLevel")?}))
                        })
                        .collect::<Option<Vec<_>>>()?;
                    Some((id.clone(), json!({"team":team})))
                })
                .collect::<Option<serde_json::Map<_, _>>>()?;
            Some(
                json!({"terminal":terminal,"turn":turn,"participantIds":participant_ids,
                "playersById":players,"compacted":true}),
            )
        })();
        if let Some(state) = compacted {
            self.state = state;
        }
    }
}
impl Match {
    fn engine_state(&self) -> AppResult<&Value> {
        if self.pack.state["compacted"] == true {
            return Err(AppError::ActionConflict);
        }
        Ok(&self.pack.state)
    }
    /// The turn resolves once its deadline passes or every required action is in.
    fn turn_due(&self, now: u64) -> bool {
        now >= self.turn_started_at_ms + TURN_MS
            || self
                .pack
                .required_player_ids
                .iter()
                .all(|p| self.actions.contains_key(p))
    }
    pub fn completed(&self) -> bool {
        !self.pack.state["terminal"].is_null()
    }
    pub fn turn(&self) -> u64 {
        self.pack.state["turn"].as_u64().unwrap_or(0)
    }
    pub fn projection(&self) -> Value {
        json!({"matchId":self.match_id,"bracketMatchId":self.bracket_match_id,"kind":"tournament-unranked","assignmentRevision":self.assignment_revision,
            "rulesetVersion":COMPETITIVE_RULESET_VERSION,"rulesetHash":ENGINE_VERSION.trim().rsplit(':').next().unwrap_or(""),"currentTurn":self.turn(),"turnEndsAtMs":self.turn_started_at_ms+TURN_MS,
            "status":if self.completed(){"completed"}else if self.actions.is_empty()&&self.turn()==0{"pending"}else{"active"},
            "terminalEventId":self.terminal_event_id,"terminalRoomRevision":self.terminal_room_revision,"progressionEndsAtMs":self.progression_ends_at_ms,"playerIds":self.pack.state["participantIds"],
            "currentState":self.pack.public_state,"stateHash":self.pack.state_hash,"submittedPlayerIds":self.actions.keys().collect::<Vec<_>>(),"terminal":self.pack.state["terminal"]})
    }
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Room {
    pub schema_version: u32,
    pub storage_version: u64,
    pub room_instance_id: Uuid,
    pub room_code: String,
    pub public: bool,
    #[serde(default)]
    pub starter_mode: StarterMode,
    #[serde(default = "default_ai_fill_enabled")]
    pub ai_fill_enabled: bool,
    pub revision: u64,
    pub accepted_commands: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub hard_expires_at_ms: u64,
    pub lobby_ends_at_ms: u64,
    pub terminal_at_ms: Option<u64>,
    pub status: Status,
    pub close_reason: Option<String>,
    pub participants: Vec<Participant>,
    pub parties: BTreeMap<String, Party>,
    pub round: Round,
    pub bracket: Option<Bracket>,
    pub cumulative_scores: BTreeMap<String, u64>,
    pub final_standings: Vec<Value>,
    pub matches: BTreeMap<Uuid, Match>,
    #[serde(default)]
    pub pending_progressions: BTreeMap<String, PendingProgression>,
    pub adventures: BTreeMap<String, Value>,
    pub last_ai_step_ms: u64,
}
impl Room {
    pub fn new(input: CreateRoom, public: bool, now: u64) -> AppResult<Self> {
        let participant = Participant::human(&input, now)?;
        Ok(Self {
            schema_version: SCHEMA_VERSION,
            storage_version: 0,
            room_instance_id: Uuid::new_v4(),
            room_code: input.room_code.unwrap_or_else(|| {
                let random = Uuid::new_v4();
                random.as_bytes()[..6]
                    .iter()
                    .map(|byte| ROOM_CODE_ALPHABET[(*byte & 31) as usize] as char)
                    .collect()
            }),
            public,
            starter_mode: input.starter_mode,
            ai_fill_enabled: input.ai_fill_enabled,
            revision: 0,
            accepted_commands: 1,
            created_at_ms: now,
            updated_at_ms: now,
            hard_expires_at_ms: now + SESSION_MAX_MS,
            lobby_ends_at_ms: now + LOBBY_MAX_MS,
            terminal_at_ms: None,
            status: Status::Waiting,
            close_reason: None,
            participants: vec![participant],
            parties: BTreeMap::new(),
            round: Round {
                index: 1,
                phase: ROUND_PHASE_WAITING.into(),
                duration_ms: input.round_duration_ms.unwrap_or(DEFAULT_ROUND_DURATION_MS),
                started_at_ms: None,
                ends_at_ms: None,
            },
            bracket: None,
            cumulative_scores: BTreeMap::new(),
            final_standings: vec![],
            matches: BTreeMap::new(),
            pending_progressions: BTreeMap::new(),
            adventures: BTreeMap::new(),
            last_ai_step_ms: 0,
        })
    }
    pub fn validate(&self, id: Uuid) -> AppResult<()> {
        if self.schema_version != SCHEMA_VERSION
            || self.room_instance_id != id
            || normalize_code(&self.room_code).ok().as_deref() != Some(&self.room_code)
            || self.participants.len() > MAX_PARTICIPANTS
            || self.matches.len() > MAX_MATCHES
            || self.pending_progressions.len() > MAX_PARTICIPANTS
            || self.accepted_commands > MAX_COMMANDS
            || self.created_at_ms.checked_add(SESSION_MAX_MS) != Some(self.hard_expires_at_ms)
            || !(1..=ROUND_COUNT).contains(&self.round.index)
            || !ROUND_DURATION_OPTIONS_MS.contains(&self.round.duration_ms)
        {
            return Err(AppError::Configuration("Invalid stored room invariants"));
        }
        let mut players = BTreeSet::new();
        let mut sessions = BTreeSet::new();
        for p in &self.participants {
            if !players.insert(&p.player_id)
                || !sessions.insert(&p.session_hash)
                || p.session_hash.len() != 64
            {
                return Err(AppError::Configuration("Invalid stored participants"));
            }
        }
        Ok(())
    }
    pub fn terminal(&self) -> bool {
        matches!(self.status, Status::Completed | Status::Closed)
    }
    pub fn retention_deadline(&self) -> u64 {
        match self.status {
            Status::Completed => {
                self.terminal_at_ms.unwrap_or(self.hard_expires_at_ms) + COMPLETED_RETENTION_MS
            }
            Status::Closed => {
                self.terminal_at_ms.unwrap_or(self.hard_expires_at_ms) + CLOSED_RETENTION_MS
            }
            _ => self.hard_expires_at_ms + COMPLETED_RETENTION_MS,
        }
    }
    pub fn receipt_deadline(&self) -> u64 {
        self.hard_expires_at_ms + COMPLETED_RETENTION_MS
    }
    pub fn active_deadline(&self) -> u64 {
        if self.status == Status::Waiting {
            self.lobby_ends_at_ms.min(self.hard_expires_at_ms)
        } else {
            self.hard_expires_at_ms
        }
    }
    pub fn authorize(&self, player: &str, session: &str) -> AppResult<usize> {
        self.participants
            .iter()
            .position(|p| p.player_id == player && p.session_hash == session && !p.ai)
            .ok_or(AppError::Forbidden)
    }
    pub fn host(&self) -> Option<&str> {
        self.participants
            .iter()
            .find(|p| !p.ai && p.connected)
            .map(|p| p.player_id.as_str())
    }
    pub fn touch(&mut self, now: u64) {
        self.revision += 1;
        self.updated_at_ms = now;
    }
    pub fn close(&mut self, now: u64, reason: &str) {
        if self.terminal() {
            return;
        }
        self.status = Status::Closed;
        self.close_reason = Some(reason.into());
        self.terminal_at_ms = Some(now);
        self.round.phase = ROUND_PHASE_COMPLETED.into();
        self.round.ends_at_ms = None;
        self.touch(now);
    }
    /// Ends the game with the scores collected so far. The caller publishes the revision:
    /// `finish_match` has already raised it, other callers use `touch`.
    fn complete(&mut self, now: u64) {
        self.status = Status::Completed;
        self.terminal_at_ms = Some(now);
        self.round.phase = ROUND_PHASE_COMPLETED.into();
        self.round.ends_at_ms = None;
        self.final_standings = self.rank_final_standings();
    }
    /// A participant inside the reconnect grace is still `connected`, so only a real leave counts.
    fn abandoned_without_ai(&self) -> bool {
        !self.ai_fill_enabled
            && self
                .participants
                .iter()
                .filter(|p| !p.ai && p.connected)
                .count()
                == 1
    }
    /// Ends a started room without AI as soon as one player is left. A bracket in progress settles
    /// through forfeits first, so `finish_match` ends the room with that round scored.
    fn end_if_abandoned(&mut self, now: u64) {
        if self.terminal()
            || self.status == Status::Waiting
            || !self.abandoned_without_ai()
            || self
                .bracket
                .as_ref()
                .is_some_and(|b| b.status != "completed")
        {
            return;
        }
        if self.cumulative_scores.is_empty() {
            self.close(now, NOT_ENOUGH_PARTICIPANTS);
        } else {
            // `closed` sends every client back to the entry screen and expires after a minute;
            // `completed` keeps the final standings readable. Clients loaded before this rule
            // accept a reason with any status and show the standings without it.
            self.close_reason = Some(NOT_ENOUGH_PARTICIPANTS.into());
            self.complete(now);
            self.touch(now);
        }
    }
    pub fn prepare_clock(&mut self, now: u64, presence_grace_until_ms: u64) {
        if self.terminal() {
            return;
        }
        if now >= self.hard_expires_at_ms {
            self.close(now, "session-expired");
            return;
        }
        if self.status == Status::Waiting && now >= self.lobby_ends_at_ms {
            self.close(now, "lobby-expired");
            return;
        }
        let mut changed = false;
        for p in &mut self.participants {
            if !p.ai && p.connected && p.presence_until_ms <= now && now >= presence_grace_until_ms
            {
                p.mark_left(now);
                changed = true;
            }
        }
        if self.status == Status::Waiting {
            let removed = self
                .participants
                .iter()
                .filter(|p| !p.connected)
                .map(|p| p.player_id.clone())
                .collect::<Vec<_>>();
            self.participants.retain(|p| p.connected);
            for id in removed {
                self.parties.remove(&id);
                self.adventures.remove(&id);
            }
        }
        if changed {
            self.touch(now);
        }
        if !self.participants.iter().any(|p| !p.ai && p.connected) {
            self.close(now, "no-human-participants");
            return;
        }
        self.end_if_abandoned(now);
        if self.terminal() {
            return;
        }
        if self.status == Status::RoundStarted
            && self.round.started_at_ms.is_some_and(|at| now < at)
            && self
                .participants
                .iter()
                .any(|p| !p.ai && p.connected && (!p.admitted || p.disconnect_pending))
        {
            self.round.started_at_ms = None;
            self.round.ends_at_ms = None;
            for p in &mut self.participants {
                if !p.ai {
                    p.ready = false;
                }
            }
            self.touch(now);
        }
    }
    pub async fn apply(
        &mut self,
        command: GameCommand,
        player: &str,
        session: &str,
        now: u64,
        compute: &Compute,
    ) -> AppResult<Option<Value>> {
        if self.accepted_commands >= MAX_COMMANDS {
            return Err(AppError::CommandLimit);
        }
        if let GameCommand::Join { display_name } = &command {
            return self.apply_join(display_name, player, session, now);
        }
        let index = self.authorize(player, session)?;
        if self.terminal()
            && !matches!(
                command,
                GameCommand::Leave
                    | GameCommand::Party {
                        progression_match_id: Some(_),
                        ..
                    }
            )
        {
            return Err(AppError::Closed);
        }
        if !self.participants[index].connected && !matches!(command, GameCommand::Leave) {
            return Err(AppError::Forbidden);
        }
        match command {
            GameCommand::Join { .. } => unreachable!(),
            GameCommand::Ready { ready, round_index } => {
                if let Some(round) = round_index {
                    if round != self.round.index || self.status != Status::RoundStarted || !ready {
                        return Err(AppError::Invalid("Field readiness is not due"));
                    }
                    if !self.participants[index].admitted || !self.parties.contains_key(player) {
                        return Err(AppError::Invalid("Choose a starter and connect first"));
                    }
                    if self.round.started_at_ms.is_some() {
                        return Ok(None);
                    }
                } else if self.status != Status::Waiting {
                    return Err(AppError::Invalid("Room is not waiting"));
                }
                if self.participants[index].ready != ready {
                    self.participants[index].ready = ready;
                    self.touch(now);
                }
            }
            GameCommand::RoundReady { round_index } => {
                if self.round.index > round_index
                    || (self.round.index == round_index
                        && matches!(self.status, Status::Tournament | Status::Completed))
                {
                    return Ok(None);
                }
                if self.round.index != round_index
                    || self.status != Status::RoundStarted
                    || !self.round.ends_at_ms.is_some_and(|at| now >= at)
                    || !self.parties.contains_key(player)
                {
                    return Err(AppError::Invalid("Round readiness is not due"));
                }
                if !self.participants[index].ready {
                    self.participants[index].ready = true;
                    self.touch(now);
                }
            }
            GameCommand::Start => {
                self.require_lobby_host(player)?;
                if self.participants.iter().any(|p| {
                    !p.connected || !p.admitted || p.disconnect_pending || (!p.ai && !p.ready)
                }) {
                    return Err(AppError::Invalid(
                        "All participants must connect and become ready",
                    ));
                }
                if self.ai_fill_enabled {
                    let target = if self.participants.len() < 4 { 4 } else { 8 };
                    while self.participants.len() < target {
                        self.add_ai(now, compute).await?;
                    }
                } else if self.participants.iter().filter(|p| !p.ai).count() < 2 {
                    return Err(AppError::Invalid(
                        "At least two humans are required without AI fill",
                    ));
                }
                self.begin_field_phase(now);
            }
            GameCommand::AddAi => {
                self.require_lobby_host(player)?;
                if !self.ai_fill_enabled {
                    return Err(AppError::Invalid("AI fill is disabled"));
                }
                self.add_ai(now, compute).await?;
            }
            GameCommand::SetAiFill { enabled } => {
                self.require_lobby_host(player)?;
                if self.ai_fill_enabled != enabled {
                    self.ai_fill_enabled = enabled;
                    if !enabled {
                        for p in self.participants.iter().filter(|p| p.ai) {
                            self.parties.remove(&p.player_id);
                            self.adventures.remove(&p.player_id);
                        }
                        self.participants.retain(|p| !p.ai);
                    }
                    self.touch(now);
                }
            }
            GameCommand::SetAiDifficulty {
                player_id,
                difficulty,
            } => {
                self.require_lobby_host(player)?;
                let participant = self
                    .participants
                    .iter_mut()
                    .find(|p| p.player_id == player_id && p.ai)
                    .ok_or(AppError::Invalid("AI participant not found"))?;
                if participant.ai_difficulty != difficulty {
                    participant.ai_difficulty = difficulty;
                    self.touch(now);
                }
            }
            GameCommand::RemoveAi { player_id } => {
                self.require_lobby_host(player)?;
                if !self
                    .participants
                    .iter()
                    .any(|p| p.player_id == player_id && p.ai)
                {
                    return Err(AppError::Invalid("AI participant not found"));
                }
                self.participants.retain(|p| p.player_id != player_id);
                self.parties.remove(&player_id);
                self.adventures.remove(&player_id);
                self.touch(now);
            }
            GameCommand::Party {
                party,
                progression_match_id: Some(match_id),
            } => {
                return self
                    .apply_progression_party(match_id, party, player, now, compute)
                    .await;
            }
            GameCommand::Party {
                party,
                progression_match_id: None,
            } => return self.apply_field_party(party, player, now, compute).await,
            GameCommand::Leave => {
                let p = &mut self.participants[index];
                if !p.connected {
                    return Ok(None);
                }
                p.mark_left(now);
                if self.status == Status::Waiting {
                    self.participants.remove(index);
                    self.parties.remove(player);
                }
                self.touch(now);
                if !self.participants.iter().any(|p| !p.ai && p.connected) {
                    self.close(now, "no-human-participants");
                }
                self.end_if_abandoned(now);
            }
            GameCommand::Action {
                match_id,
                assignment_revision,
                turn,
                action,
            } => {
                if self.status != Status::Tournament {
                    return Err(AppError::Invalid("Room has no active battle"));
                }
                let battle = self
                    .matches
                    .get(&match_id)
                    .ok_or(AppError::Invalid("Competitive match not found"))?;
                if battle.completed()
                    || battle.assignment_revision != assignment_revision
                    || battle.turn() != turn
                    || now >= battle.turn_started_at_ms + TURN_MS
                    || !battle.pack.required_player_ids.iter().any(|p| p == player)
                    || battle.actions.contains_key(player)
                {
                    return Err(AppError::ActionConflict);
                }
                compute.run(self.room_instance_id,self.storage_version,json!({"kind":"validate","state":battle.engine_state()?,"playerId":player,"action":action})).await?;
                self.matches
                    .get_mut(&match_id)
                    .ok_or(AppError::ActionConflict)?
                    .actions
                    .insert(player.into(), action);
                self.touch(now);
                self.resolve_if_due(match_id, now, compute).await?;
                return Ok(self.matches.get(&match_id).map(Match::projection));
            }
        }
        Ok(None)
    }
    fn require_lobby_host(&self, player: &str) -> AppResult<()> {
        if self.status != Status::Waiting || self.host() != Some(player) {
            return Err(AppError::Forbidden);
        }
        Ok(())
    }
    fn begin_field_phase(&mut self, now: u64) {
        self.status = Status::RoundStarted;
        self.round.phase = ROUND_PHASE_STARTED.into();
        self.round.started_at_ms = None;
        self.round.ends_at_ms = None;
        for p in &mut self.participants {
            p.ready = false;
        }
        self.touch(now);
    }
    fn apply_join(
        &mut self,
        display_name: &str,
        player: &str,
        session: &str,
        now: u64,
    ) -> AppResult<Option<Value>> {
        if self.terminal() {
            return Err(AppError::Closed);
        }
        if let Some(p) = self
            .participants
            .iter_mut()
            .find(|p| p.player_id == player || p.session_hash == session)
        {
            if p.player_id != player || p.session_hash != session || p.ai {
                return Err(AppError::RoomIdentityMismatch);
            }
            if !p.connected && self.status != Status::Waiting {
                return Err(AppError::RoomRejoinBlocked);
            }
            // Only a socket can extend the admission lease.
            if !p.admitted {
                return Ok(None);
            }
            p.connected = true;
            p.presence_until_ms = now + PRESENCE_LEASE_MS;
        } else {
            if self.status != Status::Waiting {
                return Err(AppError::RoomAlreadyStarted);
            }
            if self.participants.len() >= MAX_PARTICIPANTS {
                return Err(AppError::RoomFull);
            }
            self.participants.push(Participant {
                player_id: player.into(),
                session_hash: session.into(),
                display_name: normalize_name(display_name)?,
                ai: false,
                ai_difficulty: AiDifficulty::Normal,
                ready: false,
                connected: true,
                admitted: false,
                disconnect_pending: false,
                presence_until_ms: now + ADMISSION_MS,
                joined_at_ms: now,
                left_at_ms: None,
            });
        }
        self.touch(now);
        Ok(None)
    }
    /// Applies the move choice made after a finished match, or reads it back when `party` is null.
    async fn apply_progression_party(
        &mut self,
        match_id: Uuid,
        party: Value,
        player: &str,
        now: u64,
        compute: &Compute,
    ) -> AppResult<Option<Value>> {
        if party.is_null() {
            return self
                .read_progression_snapshot(player, match_id, now)
                .map(Some);
        }
        if !self.matches.get(&match_id).is_some_and(|m| {
            m.players.iter().any(|id| id == player) && m.terminal_event_id.is_some()
        }) {
            return Err(AppError::PartyLocked);
        }
        let completed = self.matches.get(&match_id).ok_or(AppError::PartyLocked)?;
        if completed.progression_ends_at_ms.is_some_and(|at| now >= at) {
            return self.progression_snapshot(player, now);
        }
        // Releasing the scheduling wait must not discard a legal choice while no later match exists.
        if self.matches.values().any(|m| {
            m.assignment_revision > completed.assignment_revision
                && m.players.iter().any(|id| id == player)
        }) {
            return self.progression_snapshot(player, now);
        }
        let previous_levels = if let Some(pending) = self
            .pending_progressions
            .get(player)
            .filter(|pending| pending.match_id == match_id)
        {
            pending.previous_levels.clone()
        } else {
            previous_levels(&completed.pack.state["playersById"][player]["team"])?
        };
        let current = self.parties.get(player).ok_or(AppError::PartyLocked)?;
        let value = compute.run(self.room_instance_id, self.storage_version,
            json!({"kind":"complete-progression","party":current.competitive_party,"proposed":party,"previousLevels":previous_levels})).await?;
        let roster = self
            .merge_trusted_roster(
                compute,
                player,
                &value,
                current.roster.clone(),
                now,
                "progression",
            )
            .await;
        self.parties.insert(
            player.into(),
            Party {
                competitive_party: value,
                roster,
                updated_at_ms: now,
            },
        );
        self.pending_progressions.remove(player);
        self.touch(now);
        self.progression_snapshot(player, now)
    }
    async fn apply_field_party(
        &mut self,
        party: Value,
        player: &str,
        now: u64,
        compute: &Compute,
    ) -> AppResult<Option<Value>> {
        if self.status == Status::Tournament
            || (self.status == Status::RoundStarted && self.bracket.is_some())
            || (self.status == Status::RoundStarted
                && self.round.started_at_ms.is_some()
                && self
                    .round
                    .ends_at_ms
                    .is_some_and(|at| now >= at + TOURNAMENT_PROGRESSION_MS))
        {
            return Err(AppError::PartyLocked);
        }
        let accepted = compute
            .run(
                self.room_instance_id,
                self.storage_version,
                json!({
                    "kind":"accept-party",
                    "party":party,
                    "roster":self.parties.get(player).map(|p| p.roster.clone()).unwrap_or(Value::Null),
                    "previousParty":self.parties.get(player).map(|p| &p.competitive_party),
                    "nowMs":now,
                    "trusted":false,
                    "starterSelection":if self.parties.contains_key(player) { Value::Null } else {
                        json!({"mode":self.starter_mode,"seed":format!("{}:{player}",self.room_instance_id)})
                    },
                }),
            )
            .await
            .inspect_err(|error| match error {
                AppError::ComputeRejected(rule) => {
                    tracing::warn!(event = "room.party_rejected", room_instance_id = %self.room_instance_id, player_id = %player, rule = %rule, status = ?self.status, round_index = self.round.index);
                }
                _ => {
                    tracing::error!(event = "room.party_submit_failed", room_instance_id = %self.room_instance_id, player_id = %player, code = error.code(), error = %error);
                }
            });
        let accepted = match accepted {
            Ok(accepted) => accepted,
            Err(AppError::ComputeRejected(rule)) if self.parties.contains_key(player) => {
                // Malformed submissions cannot be merged; return the stored party for recovery.
                return self.party_submission_snapshot(player, now, json!([{"rule":rule}]), true);
            }
            Err(error) => return Err(error),
        };
        let rejections = accepted
            .get("rejections")
            .filter(|value| value.is_array())
            .cloned()
            .unwrap_or_else(|| json!([]));
        for rejection in rejections.as_array().into_iter().flatten() {
            tracing::warn!(event = "room.party_rejected", room_instance_id = %self.room_instance_id, player_id = %player, rule = rejection["rule"].as_str().unwrap_or("unknown"), slot_index = ?rejection["slotIndex"], partial = true, status = ?self.status, round_index = self.round.index);
        }
        let value = accepted
            .get("party")
            .filter(|party| party.is_object())
            .ok_or(AppError::ComputeInvalid("accepted_party"))?
            .clone();
        let roster = accepted
            .get("roster")
            .filter(|roster| roster.is_object())
            .ok_or(AppError::ComputeInvalid("accepted_roster"))?
            .clone();
        if self
            .parties
            .get(player)
            .is_none_or(|old| old.competitive_party != value)
        {
            self.parties.insert(
                player.into(),
                Party {
                    competitive_party: value,
                    roster,
                    updated_at_ms: now,
                },
            );
            self.touch(now);
        } else if let Some(current) = self.parties.get_mut(player) {
            current.roster = roster;
        }
        self.party_submission_snapshot(
            player,
            now,
            rejections,
            accepted["reset"].as_bool().unwrap_or(false),
        )
    }
    async fn add_ai(&mut self, now: u64, compute: &Compute) -> AppResult<()> {
        if self.participants.len() >= MAX_PARTICIPANTS {
            return Err(AppError::RoomFull);
        }
        let id = format!("ai-{}", Uuid::new_v4());
        let seed = Uuid::new_v4().to_string();
        let party = compute
            .run(
                self.room_instance_id,
                self.storage_version,
                json!({"kind":"initial-party","seed":seed,"starterSelection":{"mode":self.starter_mode,"seed":format!("{}:{id}",self.room_instance_id)}}),
            )
            .await?;
        let start_index = (Uuid::new_v4().as_u128() as usize) % AI_DISPLAY_NAMES.len();
        let display_name = (0..AI_DISPLAY_NAMES.len())
            .map(|offset| AI_DISPLAY_NAMES[(start_index + offset) % AI_DISPLAY_NAMES.len()])
            .find(|name| !self.participants.iter().any(|p| p.display_name == *name))
            .ok_or(AppError::Internal("AI display name pool exhausted"))?;
        self.participants.push(Participant {
            player_id: id.clone(),
            display_name: display_name.to_owned(),
            session_hash: hash_bytes(Uuid::new_v4().as_bytes()),
            ai: true,
            ai_difficulty: AiDifficulty::Normal,
            ready: true,
            connected: true,
            admitted: true,
            disconnect_pending: false,
            presence_until_ms: self.hard_expires_at_ms,
            joined_at_ms: now,
            left_at_ms: None,
        });
        self.parties.insert(
            id,
            Party {
                competitive_party: party,
                roster: Value::Null,
                updated_at_ms: now,
            },
        );
        self.touch(now);
        Ok(())
    }
    /// Room-level steps fail the whole call; a failing tournament match is rolled back and retried
    /// on its own schedule through `faults` so the other matches still advance and commit.
    pub async fn advance_game(
        &mut self,
        now: u64,
        compute: &Compute,
        faults: &mut RoomFaults,
        presence_grace_until_ms: u64,
    ) -> AppResult<()> {
        let faults = &mut faults.matches;
        if self.status != Status::Tournament {
            faults.0.clear();
        }
        self.expire_progressions(now);
        self.prepare_clock(now, presence_grace_until_ms);
        if self.terminal() {
            return Ok(());
        }
        self.release_late_ready(now);
        if self.finish_result_display(now) {
            return Ok(());
        }
        self.start_countdown_if_ready(now);
        if self.create_bracket_if_due(now)? {
            return Ok(());
        }
        self.start_tournament_if_due(now, compute).await?;
        if self.status != Status::Tournament {
            return Ok(());
        }
        self.advance_matches(now, compute, faults).await;
        Ok(())
    }
    fn expire_progressions(&mut self, now: u64) {
        let expired = self
            .pending_progressions
            .iter()
            .filter(|(id, pending)| {
                now >= pending.expires_at_ms
                    || !self
                        .participants
                        .iter()
                        .any(|p| p.player_id == **id && p.connected)
            })
            .map(|(id, _)| id.clone())
            .collect::<Vec<_>>();
        for id in expired {
            self.pending_progressions.remove(&id);
            self.touch(now);
        }
    }
    fn release_late_ready(&mut self, now: u64) {
        // A missing client must not keep everyone at the field-to-tournament barrier indefinitely.
        if self.status == Status::RoundStarted
            && self.bracket.is_none()
            && self
                .round
                .ends_at_ms
                .is_some_and(|at| now >= at + TOURNAMENT_PROGRESSION_MS)
        {
            for p in &mut self.participants {
                if p.connected && !p.ready && self.parties.contains_key(&p.player_id) {
                    p.ready = true;
                }
            }
            self.touch(now);
        }
    }
    /// True while a completed bracket is on display, including the tick that opens the next round.
    /// The caller must stop the tick there.
    fn finish_result_display(&mut self, now: u64) -> bool {
        if self.status == Status::Tournament
            && self
                .bracket
                .as_ref()
                .is_some_and(|b| b.status == "completed")
        {
            if self.round.ends_at_ms.is_some_and(|at| now >= at)
                && self.pending_progressions.is_empty()
            {
                self.round.index += 1;
                self.bracket = None;
                self.begin_field_phase(now);
            }
            return true;
        }
        false
    }
    fn start_countdown_if_ready(&mut self, now: u64) {
        if self.status == Status::RoundStarted
            && self.round.started_at_ms.is_none()
            && self.participants.iter().filter(|p| p.connected).all(|p| {
                p.admitted
                    && !p.disconnect_pending
                    && p.ready
                    && self.parties.contains_key(&p.player_id)
            })
        {
            self.round.started_at_ms = Some(now + ROUND_START_COUNTDOWN_MS);
            self.round.ends_at_ms = Some(now + ROUND_START_COUNTDOWN_MS + self.round.duration_ms);
            for p in &mut self.participants {
                if !p.ai {
                    p.ready = false;
                }
            }
            self.touch(now);
        }
    }
    /// True when the room closed for lack of entrants, which ends the tick.
    fn create_bracket_if_due(&mut self, now: u64) -> AppResult<bool> {
        if self.status == Status::RoundStarted
            && self.bracket.is_none()
            && self.round.ends_at_ms.is_some_and(|at| now >= at)
            && self
                .participants
                .iter()
                .filter(|p| p.connected)
                .all(|p| p.ai || p.ready)
        {
            let mut entrants = self
                .participants
                .iter()
                .filter(|p| p.connected)
                .collect::<Vec<_>>();
            // Seeds are random every tournament. Seeding by join order always paired the
            // humans with the AI filled in last, so two humans never met in round 1.
            entrants.shuffle(&mut rand::rng());
            let participants = entrants
                .into_iter()
                .enumerate()
                .map(|(i, p)| Entrant {
                    player_id: p.player_id.clone(),
                    display_name: p.display_name.clone(),
                    seed: i + 1,
                })
                .collect::<Vec<_>>();
            // `prepare_clock` has already ended a room without AI fill. With AI fill on, only a
            // game started by eight humans has no AI, and it keeps closing here as before.
            if participants.len() < 2 {
                self.close(now, NOT_ENOUGH_PARTICIPANTS);
                return Ok(true);
            }
            self.bracket = Some(Bracket::new(participants, self.round.index)?);
            // Start the full briefing only once the actual entrants are committed.
            self.round.ends_at_ms = Some(now);
            self.touch(now);
        }
        Ok(false)
    }
    async fn start_tournament_if_due(&mut self, now: u64, compute: &Compute) -> AppResult<()> {
        if self.status == Status::RoundStarted
            && self.bracket.is_some()
            && self
                .round
                .ends_at_ms
                .is_some_and(|at| now >= at + TOURNAMENT_BRIEFING_MS)
            && self
                .participants
                .iter()
                .filter(|p| p.connected)
                .all(|p| p.ai || p.ready)
        {
            let participants = self.bracket.as_ref().unwrap().participants.clone();
            for p in &participants {
                let party = self.parties.get(&p.player_id).ok_or(AppError::Internal(
                    "bracket entrant has no party at tournament start",
                ))?;
                let normalized=compute.run(self.room_instance_id,self.storage_version,json!({"kind":"normalize-party","party":party.competitive_party,"restore":true})).await?;
                self.parties.insert(
                    p.player_id.clone(),
                    Party {
                        competitive_party: normalized,
                        roster: party.roster.clone(),
                        updated_at_ms: now,
                    },
                );
            }
            self.status = Status::Tournament;
            self.round.phase = ROUND_PHASE_TOURNAMENT.into();
            self.touch(now);
        }
        Ok(())
    }
    async fn advance_matches(&mut self, now: u64, compute: &Compute, faults: &mut FaultMap) {
        self.ensure_matches(now, compute, faults).await;
        let ids = self.active_matches();
        let ready = self
            .bracket
            .as_ref()
            .map(Bracket::ready)
            .unwrap_or_default();
        faults.0.retain(|key, _| {
            ids.iter()
                .any(|id| format!("{id}:{}", self.matches[id].turn()) == *key)
                || ready.iter().any(|m| m.match_id == *key)
        });
        for id in ids {
            let key = format!("{id}:{}", self.matches[&id].turn());
            if faults.waiting(&key, now) || !self.match_due(id, now) {
                continue;
            }
            if faults.close_due(&key, now) {
                tracing::error!(event = "room.closed_after_match_failures", room_instance_id = %self.room_instance_id, match_id = %id);
                self.close(now, "session-expired");
                return;
            }
            // A failed step must leave no half-applied result behind, e.g. a terminal pack without
            // its bracket record would never be picked up again.
            let backup = self.clone();
            match self.advance_match(id, now, compute).await {
                Ok(()) => faults.clear(&key),
                Err(error) => {
                    *self = backup;
                    let (failures, log) = faults.record(&key, now, &error);
                    if log {
                        tracing::warn!(event = "match.step_failed", room_instance_id = %self.room_instance_id, match_id = %id, failures, deterministic = error.deterministic(), code = error.code(), error = %error, detail = ?error.detail());
                    }
                }
            }
            if self.status != Status::Tournament {
                break;
            }
        }
        if self.status == Status::Tournament {
            self.ensure_matches(now, compute, faults).await;
        }
    }
    fn absent_player(&self, battle: &Match) -> Option<String> {
        battle
            .players
            .iter()
            .find(|id| {
                !self
                    .participants
                    .iter()
                    .any(|p| &p.player_id == *id && p.connected)
            })
            .cloned()
    }
    /// AI players that still owe an action for the current turn and may choose now.
    fn pending_ai_players(&self, battle: &Match, now: u64) -> Vec<String> {
        let ready_ms = if is_ai_only_match(&self.participants, battle) {
            AI_ONLY_TURN_READY_MS
        } else {
            1_000
        };
        if now < battle.turn_started_at_ms + ready_ms || now >= battle.turn_started_at_ms + TURN_MS
        {
            return Vec::new();
        }
        battle
            .pack
            .required_player_ids
            .iter()
            .filter(|id| {
                !battle.actions.contains_key(*id)
                    && self
                        .participants
                        .iter()
                        .any(|p| p.player_id == **id && p.ai && p.connected)
            })
            .cloned()
            .collect()
    }
    /// Whether `advance_match` would do anything for this match right now.
    fn match_due(&self, id: Uuid, now: u64) -> bool {
        self.matches.get(&id).is_some_and(|battle| {
            self.absent_player(battle).is_some()
                || battle.turn_due(now)
                || !self.pending_ai_players(battle, now).is_empty()
        })
    }
    async fn advance_match(&mut self, id: Uuid, now: u64, compute: &Compute) -> AppResult<()> {
        let battle = self.matches.get(&id).ok_or(AppError::ActionConflict)?;
        if let Some(loser) = self.absent_player(battle) {
            return self.forfeit_match(id, &loser, now, compute).await;
        }
        for player in self.pending_ai_players(battle, now) {
            let battle = self.matches.get(&id).ok_or(AppError::ActionConflict)?;
            let difficulty = self
                .participants
                .iter()
                .find(|p| p.player_id == player)
                .map(|p| p.ai_difficulty)
                .unwrap_or_default();
            let decision_seed = format!("{}:{}:{}", battle.seed, player, battle.turn());
            let action=compute.run(self.room_instance_id,self.storage_version,json!({"kind":"choose-ai","state":battle.engine_state()?,"playerId":player,"difficulty":difficulty,"seed":decision_seed})).await
                .inspect_err(|error| tracing::debug!(event="match.ai_choice_failed",room_instance_id=%self.room_instance_id,match_id=%id,player_id=%player,turn=battle.turn(),code=error.code(),error=%error,detail=?error.detail()))?;
            self.matches
                .get_mut(&id)
                .ok_or(AppError::ActionConflict)?
                .actions
                .insert(player, action);
            self.touch(now);
        }
        self.resolve_if_due(id, now, compute).await
    }
    async fn forfeit_match(
        &mut self,
        id: Uuid,
        loser: &str,
        now: u64,
        compute: &Compute,
    ) -> AppResult<()> {
        let battle = self.matches.get(&id).ok_or(AppError::ActionConflict)?;
        let pack = compute
            .battle(
                self.room_instance_id,
                self.storage_version,
                json!({"kind":"forfeit","state":battle.engine_state()?,"loserPlayerId":loser}),
                &battle.players,
            )
            .await?;
        self.matches
            .get_mut(&id)
            .ok_or(AppError::ActionConflict)?
            .pack = pack;
        self.finish_match(id, now, compute).await
    }
    async fn ensure_matches(&mut self, now: u64, compute: &Compute, faults: &mut FaultMap) {
        let ready = self
            .bracket
            .as_ref()
            .map(Bracket::ready)
            .unwrap_or_default();
        for bracket in ready {
            if bracket
                .participant_ids
                .iter()
                .any(|id| self.pending_progressions.contains_key(id))
            {
                continue;
            }
            if self
                .matches
                .values()
                .any(|m| m.bracket_match_id == bracket.match_id)
            {
                continue;
            }
            if faults.waiting(&bracket.match_id, now) {
                continue;
            }
            if faults.close_due(&bracket.match_id, now) {
                tracing::error!(event = "room.closed_after_match_failures", room_instance_id = %self.room_instance_id, bracket_match_id = %bracket.match_id);
                self.close(now, "session-expired");
                return;
            }
            // One pairing that cannot start must not keep the other pairings from starting.
            let (players, seed, pack) = match self.initialize_match(&bracket, compute).await {
                Ok(initialized) => initialized,
                Err(error) => {
                    let (failures, log) = faults.record(&bracket.match_id, now, &error);
                    if log {
                        tracing::error!(event = "match.initialize_failed", room_instance_id = %self.room_instance_id, bracket_match_id = %bracket.match_id, players = ?bracket.participant_ids, failures, code = error.code(), error = %error, detail = ?error.detail());
                    }
                    continue;
                }
            };
            faults.clear(&bracket.match_id);
            let id = Uuid::new_v4();
            self.touch(now);
            self.matches.insert(
                id,
                Match {
                    match_id: id,
                    bracket_match_id: bracket.match_id,
                    assignment_revision: self.revision,
                    seed,
                    players,
                    pack,
                    turn_started_at_ms: now,
                    actions: BTreeMap::new(),
                    terminal_event_id: None,
                    terminal_room_revision: None,
                    progression_ends_at_ms: None,
                },
            );
        }
    }
    async fn initialize_match(
        &self,
        bracket: &BracketMatch,
        compute: &Compute,
    ) -> AppResult<([String; 2], String, BattlePack)> {
        let mut players = bracket.participant_ids.clone();
        players.sort();
        let parties = players
            .iter()
            .map(|id| {
                self.parties
                    .get(id)
                    .map(|p| {
                        let entrant = if id == &bracket.participant_a.player_id {
                            &bracket.participant_a
                        } else {
                            &bracket.participant_b
                        };
                        json!({"playerId":id,"seed":entrant.seed,"party":p.competitive_party})
                    })
                    .ok_or(AppError::Internal(
                        "bracket entrant has no competitive party",
                    ))
            })
            .collect::<AppResult<Vec<_>>>()?;
        let seed = Uuid::new_v4().to_string();
        let pack = compute
            .battle(
                self.room_instance_id,
                self.storage_version,
                json!({"kind":"initialize","players":parties,"seed":seed}),
                &players,
            )
            .await?;
        Ok((players, seed, pack))
    }
    async fn resolve_if_due(&mut self, id: Uuid, now: u64, compute: &Compute) -> AppResult<()> {
        let m = self.matches.get(&id).ok_or(AppError::ActionConflict)?;
        if m.completed() {
            return Ok(());
        }
        if !m.turn_due(now) {
            return Ok(());
        }
        let pack = compute
            .battle(
                self.room_instance_id,
                self.storage_version,
                json!({"kind":"resolve","state":m.engine_state()?,"actions":m.actions,"seed":m.seed}),
                &m.players,
            )
            .await
            .inspect_err(|error| {
                tracing::debug!(event = "match.resolve_failed", room_instance_id = %self.room_instance_id, match_id = %id, turn = m.turn(), actions = m.actions.len(), code = error.code(), error = %error, detail = ?error.detail());
            })?;
        if pack.state["terminal"].is_null() && pack.state["turn"].as_u64().unwrap_or(0) <= m.turn()
        {
            tracing::debug!(event = "match.resolve_stalled", room_instance_id = %self.room_instance_id, match_id = %id, turn = m.turn(), returned_turn = %pack.state["turn"]);
            return Err(AppError::ComputeInvalid("resolve_stalled"));
        }
        let m = self.matches.get_mut(&id).ok_or(AppError::ActionConflict)?;
        m.pack = pack;
        m.actions.clear();
        m.turn_started_at_ms = now;
        self.touch(now);
        if self.matches[&id].completed() {
            self.finish_match(id, now, compute).await?;
        }
        Ok(())
    }
    async fn finish_match(&mut self, id: Uuid, now: u64, compute: &Compute) -> AppResult<()> {
        if self.status != Status::Tournament {
            return Err(AppError::Closed);
        }
        let m = self.matches.get(&id).ok_or(AppError::ActionConflict)?;
        if m.terminal_event_id.is_some() {
            return Ok(());
        }
        let ai_players = m
            .players
            .iter()
            .filter(|id| {
                self.participants
                    .iter()
                    .any(|p| p.player_id == **id && p.ai)
            })
            .cloned()
            .collect::<Vec<_>>();
        let pack = compute
            .battle(
                self.room_instance_id,
                self.storage_version,
                json!({"kind":"settle-tournament","state":m.engine_state()?,"aiPlayerIds":ai_players}),
                &m.players,
            )
            .await?;
        for player in &m.players {
            let mut party = pack.state["tournamentRewardParties"][player].clone();
            if !party.is_object() {
                return Err(AppError::ComputeInvalid("reward_party_missing"));
            }
            let original = &self
                .parties
                .get(player)
                .ok_or(AppError::Internal("finished match player has no party"))?
                .competitive_party;
            party["activeSlotIndex"] = original["activeSlotIndex"].clone();
            for member in party["members"]
                .as_array_mut()
                .ok_or(AppError::ComputeInvalid("reward_party_members"))?
            {
                if !member.is_object() {
                    return Err(AppError::ComputeInvalid("reward_party_member"));
                }
                let old = original["members"]
                    .as_array()
                    .ok_or(AppError::Internal("stored party has no member list"))?
                    .iter()
                    .find(|old| old["slotIndex"] == member["slotIndex"])
                    .ok_or(AppError::ComputeInvalid("reward_party_slot"))?;
                // Tournament matches already restore parties; experience must not consume persistent held items.
                member["heldItemId"] = old["heldItemId"].clone();
            }
            let mut roster = self
                .parties
                .get(player)
                .map(|p| p.roster.clone())
                .unwrap_or(Value::Null);
            if !ai_players.contains(player) {
                roster = self
                    .merge_trusted_roster(compute, player, &party, roster, now, "tournament_reward")
                    .await;
            }
            self.parties.insert(
                player.clone(),
                Party {
                    competitive_party: party,
                    roster,
                    updated_at_ms: now,
                },
            );
            self.adventures.remove(player);
            let team = &pack.state["playersById"][player]["team"];
            let members = team
                .as_array()
                .ok_or(AppError::ComputeInvalid("settled_team"))?;
            if !ai_players.contains(player)
                && members
                    .iter()
                    .any(|member| member["experienceGained"].as_u64().unwrap_or(0) > 0)
            {
                let previous_levels = previous_levels(team)?;
                self.pending_progressions.insert(
                    player.clone(),
                    PendingProgression {
                        match_id: id,
                        previous_levels,
                        expires_at_ms: now + TOURNAMENT_MOVE_CHOICE_WAIT_MAX_MS,
                    },
                );
            }
        }
        let m = self.matches.get_mut(&id).ok_or(AppError::ActionConflict)?;
        m.pack = pack;
        let winner = m.pack.state["terminal"]["winnerPlayerId"]
            .as_str()
            .ok_or(AppError::ComputeInvalid("terminal_winner"))?
            .to_owned();
        let reason = m.pack.state["terminal"]["reason"]
            .as_str()
            .ok_or(AppError::ComputeInvalid("terminal_reason"))?
            .to_owned();
        if !m.players.contains(&winner) || !TERMINAL_REASONS.contains(&reason.as_str()) {
            return Err(AppError::ComputeInvalid("terminal_outcome"));
        }
        m.pack.compact_terminal_state();
        self.revision += 1;
        self.updated_at_ms = now;
        m.terminal_event_id = Some(Uuid::new_v4());
        m.terminal_room_revision = Some(self.revision);
        m.progression_ends_at_ms = Some(now + TOURNAMENT_MOVE_CHOICE_WAIT_MAX_MS);
        let bracket = self.bracket.as_mut().ok_or(AppError::Internal(
            "tournament match finished without a bracket",
        ))?;
        bracket.record(&m.bracket_match_id, &winner, &reason, now)?;
        if bracket.status == "completed" {
            for (player, score) in bracket.scores()? {
                *self.cumulative_scores.entry(player).or_default() += score;
            }
            if self.round.index >= ROUND_COUNT {
                self.complete(now);
            } else if self.abandoned_without_ai() {
                self.close_reason = Some(NOT_ENOUGH_PARTICIPANTS.into());
                self.complete(now);
            } else {
                self.round.ends_at_ms = Some(now + TOURNAMENT_RESULT_MS);
            }
        }
        Ok(())
    }
    /// Left while matches were still to come. A player knocked out of the last bracket has none left.
    fn quit_early(&self, player_id: &str) -> bool {
        let left_at_ms = self
            .participants
            .iter()
            .find(|p| p.player_id == player_id)
            .and_then(|p| p.left_at_ms);
        left_at_ms.is_some_and(|left_at_ms| {
            !self
                .bracket
                .iter()
                .filter(|b| b.game_round_index >= ROUND_COUNT)
                .flat_map(|b| &b.completed_rounds)
                .flat_map(|round| &round.matches)
                .any(|m| {
                    m.loser_player_id.as_deref() == Some(player_id)
                        // Leaving forfeits the running match, so that one ends no earlier.
                        && m.completed_at_ms.is_some_and(|at| at < left_at_ms)
                })
        })
    }
    /// Ranks everyone who scored by total. Players who quit keep the points they earned but come
    /// after everyone else, so none of them wins the game. A game that ends between brackets has no
    /// seeds to break ties with, so join order decides.
    fn rank_final_standings(&self) -> Vec<Value> {
        struct Row {
            player_id: String,
            display_name: String,
            seed: Option<usize>,
            joined_at_ms: u64,
            score: u64,
            left: bool,
        }
        let mut seen = BTreeSet::new();
        let mut ranked = Vec::new();
        for p in self.bracket.iter().flat_map(|b| &b.participants) {
            if seen.insert(p.player_id.clone()) {
                let joined_at_ms = self
                    .participants
                    .iter()
                    .find(|participant| participant.player_id == p.player_id)
                    .map_or(u64::MAX, |participant| participant.joined_at_ms);
                ranked.push(Row {
                    player_id: p.player_id.clone(),
                    display_name: p.display_name.clone(),
                    seed: Some(p.seed),
                    joined_at_ms,
                    score: *self.cumulative_scores.get(&p.player_id).unwrap_or(&0),
                    left: self.quit_early(&p.player_id),
                });
            }
        }
        for (player_id, score) in &self.cumulative_scores {
            if seen.insert(player_id.clone()) {
                let participant = self.participants.iter().find(|p| p.player_id == *player_id);
                ranked.push(Row {
                    player_id: player_id.clone(),
                    display_name: participant
                        .map_or_else(|| "플레이어".to_owned(), |p| p.display_name.clone()),
                    seed: None,
                    joined_at_ms: participant.map_or(u64::MAX, |p| p.joined_at_ms),
                    score: *score,
                    left: self.quit_early(player_id),
                });
            }
        }
        ranked.sort_by(|a, b| {
            a.left
                .cmp(&b.left)
                .then_with(|| b.score.cmp(&a.score))
                .then_with(|| b.seed.is_some().cmp(&a.seed.is_some()))
                .then_with(|| a.seed.cmp(&b.seed))
                .then_with(|| a.joined_at_ms.cmp(&b.joined_at_ms))
                .then_with(|| a.player_id.as_bytes().cmp(b.player_id.as_bytes()))
        });
        let mut last = None;
        let mut rank = 0;
        ranked
            .iter()
            .enumerate()
            .map(|(i, row)| {
                if last != Some((row.left, row.score)) {
                    rank = i + 1;
                    last = Some((row.left, row.score));
                }
                let mut standing = json!({"playerId":row.player_id,"displayName":row.display_name,"score":row.score,"rank":rank});
                if row.left {
                    standing["left"] = json!(true);
                }
                standing
            })
            .collect()
    }
    /// Folds a server-produced party into the player's roster. A failed merge keeps the previous
    /// roster: the party itself is already authoritative.
    async fn merge_trusted_roster(
        &self,
        compute: &Compute,
        player: &str,
        party: &Value,
        roster: Value,
        now: u64,
        stage: &'static str,
    ) -> Value {
        let merged = compute
            .run(
                self.room_instance_id,
                self.storage_version,
                json!({"kind":"accept-party","party":party,"roster":roster,"nowMs":now,"trusted":true}),
            )
            .await
            .and_then(|accepted| {
                accepted
                    .get("roster")
                    .filter(|roster| roster.is_object())
                    .cloned()
                    .ok_or(AppError::ComputeInvalid("accepted_roster"))
            });
        match merged {
            Ok(merged) => merged,
            Err(error) => {
                tracing::warn!(event = "room.roster_merge_failed", room_instance_id = %self.room_instance_id, player_id = %player, stage, code = error.code(), error = %error, detail = ?error.detail());
                roster
            }
        }
    }
    pub async fn step_ai(
        &mut self,
        now: u64,
        compute: &Compute,
        faults: &mut RoomFaults,
    ) -> AppResult<()> {
        if self.terminal() || self.status == Status::Waiting || now < self.last_ai_step_ms + 250 {
            return Ok(());
        }
        let faults = &mut faults.ai_steps;
        faults
            .0
            .retain(|id, _| self.participants.iter().any(|p| p.player_id == *id));
        // Every participant, connected or not, so AI slots match `position()` and the web
        // (which both derive slots from the full sorted roster).
        let ids = self
            .participants
            .iter()
            .map(|p| p.player_id.clone())
            .collect::<Vec<_>>();
        let (starting, gathering) = self.field_phase(now);
        let jobs=self.participants.iter().filter(|p|p.ai&&p.connected&&!faults.waiting(&p.player_id,now)).map(|p|{
            let id=p.player_id.clone();let difficulty=p.ai_difficulty;let party=self.parties.get(&id).map(|p|p.competitive_party.clone()).unwrap_or(Value::Null);
            let operation=json!({"kind":"ai-step","party":party,"adventure":self.adventures.get(&id),"nowMs":now,"roundIndex":self.round.index,"preparing":self.status==Status::RoundStarted&&!gathering&&!starting,"starting":starting,"gathering":gathering,"playerId":id,"playerIds":ids,"difficulty":difficulty,"startAtMs":self.round.started_at_ms,"roundDurationMs":self.round.duration_ms,"seed":format!("{}:{id}:{now}",self.room_instance_id)});
            let revision=self.storage_version;let room=self.room_instance_id;
            async move {(id,compute.run(room,revision,operation).await)}
        });
        let results = futures_util::future::join_all(jobs).await;
        let mut failures = 0;
        // Busy means the background compute lane was full and the step is simply retried next tick.
        let mut busy = 0;
        let mut first_failure: Option<&'static str> = None;
        // A failing AI is retried with backoff and reported on that schedule, not every tick.
        let mut log_failures = false;
        for (id, result) in results {
            let value = match result {
                Ok(v) => v,
                Err(AppError::Busy) => {
                    busy += 1;
                    continue;
                }
                Err(error) => {
                    failures += 1;
                    first_failure.get_or_insert(error.code());
                    log_failures |= faults.record(&id, now, &error).1;
                    continue;
                }
            };
            if let Some(adventure) = value.get("adventure").filter(|v| v.is_object()) {
                self.adventures.insert(id.clone(), adventure.clone());
                faults.clear(&id);
            } else {
                failures += 1;
                first_failure.get_or_insert("ADVENTURE_MISSING");
                log_failures |= faults
                    .record(&id, now, &AppError::ComputeInvalid("adventure_missing"))
                    .1;
                continue;
            }
            if self.status == Status::RoundStarted {
                if let Some(party) = value.get("party").filter(|p| !p.is_null())
                    && self
                        .parties
                        .get(&id)
                        .is_none_or(|p| &p.competitive_party != party)
                {
                    self.parties.insert(
                        id.clone(),
                        Party {
                            competitive_party: party.clone(),
                            roster: Value::Null,
                            updated_at_ms: now,
                        },
                    );
                    self.touch(now);
                }
                if starting
                    && let Some(p) = self
                        .participants
                        .iter_mut()
                        .find(|p| p.player_id == id && !p.ready)
                {
                    p.ready = true;
                    self.touch(now);
                }
            }
        }
        if failures > 0 && log_failures {
            tracing::warn!(event="room.ai_step_failed",room_instance_id=%self.room_instance_id,failures,busy,first_failure=first_failure.unwrap_or("none"),round_index=self.round.index);
        } else if failures == 0 && busy > 0 {
            tracing::debug!(event="room.ai_step_busy",room_instance_id=%self.room_instance_id,busy);
        }
        self.last_ai_step_ms = now;
        Ok(())
    }
    /// (starting, gathering): lined up before the round countdown ends, and called back to the
    /// tournament once the field round is over.
    fn field_phase(&self, now: u64) -> (bool, bool) {
        let starting = self.status == Status::RoundStarted
            && self.round.started_at_ms.is_none_or(|at| now < at);
        let gathering =
            self.status == Status::Tournament || self.round.ends_at_ms.is_some_and(|at| now >= at);
        (starting, gathering)
    }
    pub fn active_matches(&self) -> Vec<Uuid> {
        if self.status != Status::Tournament {
            return Vec::new();
        }
        let ids = self
            .bracket
            .as_ref()
            .map(Bracket::ready)
            .unwrap_or_default()
            .into_iter()
            .map(|m| m.match_id)
            .collect::<BTreeSet<_>>();
        self.matches
            .values()
            .filter(|m| !m.completed() && ids.contains(&m.bracket_match_id))
            .map(|m| m.match_id)
            .collect()
    }
    pub fn read_progression_snapshot(
        &self,
        player: &str,
        match_id: Uuid,
        now: u64,
    ) -> AppResult<Value> {
        if !self.matches.get(&match_id).is_some_and(|m| {
            m.players.iter().any(|id| id == player) && m.terminal_event_id.is_some()
        }) {
            return Err(AppError::PartyLocked);
        }
        self.progression_snapshot(player, now)?
            .ok_or(AppError::PartyLocked)
    }

    fn progression_snapshot(&self, player: &str, now: u64) -> AppResult<Option<Value>> {
        let mut snapshot = self.snapshot(None);
        snapshot["serverNowMs"] = json!(now);
        snapshot["progressionParty"] = self
            .parties
            .get(player)
            .ok_or(AppError::PartyLocked)?
            .competitive_party
            .clone();
        Ok(Some(snapshot))
    }
    fn party_submission_snapshot(
        &self,
        player: &str,
        now: u64,
        rejections: Value,
        reset: bool,
    ) -> AppResult<Option<Value>> {
        let mut snapshot = self.snapshot(None);
        snapshot["serverNowMs"] = json!(now);
        snapshot["partyAcceptance"] = json!({
            "party": self.parties.get(player).ok_or(AppError::PartyLocked)?.competitive_party,
            "rejections": rejections,
            "reset": reset,
        });
        Ok(Some(snapshot))
    }
    pub fn snapshot(&self, after: Option<u64>) -> Value {
        let mut terminal = self
            .matches
            .values()
            .filter(|m| {
                m.terminal_room_revision
                    .is_some_and(|r| after.is_none_or(|a| r > a))
            })
            .collect::<Vec<_>>();
        terminal.sort_by_key(|m| (m.terminal_room_revision, m.terminal_event_id));
        let terminal = if after.is_none() {
            terminal
                .into_iter()
                .rev()
                .take(TERMINAL_PAGE_SIZE)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect::<Vec<_>>()
        } else {
            terminal.into_iter().take(TERMINAL_PAGE_SIZE).collect()
        };
        let assignments = self
            .active_matches()
            .iter()
            .filter_map(|id| self.matches.get(id))
            .map(Match::projection)
            .collect::<Vec<_>>();
        let ready = if self.status == Status::Tournament {
            self.bracket
                .as_ref()
                .map(Bracket::ready)
                .unwrap_or_default()
        } else {
            Vec::new()
        };
        let parties=self.parties.iter().filter_map(|(id,p)| {
            let members=p.competitive_party["members"].as_array()?;let active=members.iter().find(|m|m["slotIndex"]==p.competitive_party["activeSlotIndex"])?;
            Some((id.clone(),json!({"playerId":id,"displayName":self.participants.iter().find(|p|&p.player_id==id).map(|p|p.display_name.as_str()).unwrap_or(id),"representativePokemon":{"speciesId":active["speciesId"],"level":active["level"],"currentHp":active["currentHp"],"maxHp":active["maxHp"]},"partySize":members.len(),"updatedAtMs":p.updated_at_ms})))
        }).collect::<BTreeMap<_,_>>();
        let mut result = json!({"roomCode":self.room_code,"roomInstanceId":self.room_instance_id,"backend":"rust","starterMode":self.starter_mode,"aiFillEnabled":self.ai_fill_enabled,"visibility":if self.public{"public"}else{"private"},"status":self.status,"createdAtMs":self.created_at_ms,"updatedAtMs":self.updated_at_ms,"revision":self.revision,"expiresAtMs":if self.terminal(){self.retention_deadline()}else{self.active_deadline()},"hostPlayerId":self.host(),"participants":self.participants.iter().map(Participant::public).collect::<Vec<_>>(),"partySnapshots":parties,"round":self.round,"tournament":{"version":2,"bracket":self.bracket,"activeMatchId":ready.first().map(|m|m.match_id.as_str()),"activeMatchAuthority":if !ready.is_empty(){Some("server")}else{None},"cumulativeScores":self.cumulative_scores},"finalStandings":self.final_standings,"competitiveAssignments":assignments,"competitiveTransitions":terminal.iter().map(|m|json!({"terminalEventId":m.terminal_event_id,"terminalRoomRevision":m.terminal_room_revision,"projection":m.projection()})).collect::<Vec<_>>()});
        if let Some(projection) = assignments.first() {
            result["competitive"] = projection.clone();
        }
        if let Some(reason) = &self.close_reason {
            result["closeReason"] = json!(reason);
        }
        result
    }
    pub fn position(&self, player: &str, now: u64) -> Option<Value> {
        let (starting, gathering) = self.field_phase(now);
        if !starting && !gathering {
            return None;
        }
        let mut ids = self
            .participants
            .iter()
            .map(|p| p.player_id.as_str())
            .collect::<Vec<_>>();
        ids.sort();
        let i = ids.iter().position(|id| *id == player)? as u64;
        Some(
            json!({"map":FIELD_MAP_KEY,"x":ROUND_SPAWN_BASE_X+(i%ROUND_SPAWN_COLUMNS)*ROUND_SPAWN_STEP,"y":ROUND_SPAWN_BASE_Y+if starting{ROUND_SPAWN_START_Y_OFFSET}else{0}+(i/ROUND_SPAWN_COLUMNS)*ROUND_SPAWN_STEP,"facing":if starting{"front"}else{"back"}}),
        )
    }
}

/// Slot index to pre-match level for every member of a settled engine team.
fn previous_levels(team: &Value) -> AppResult<BTreeMap<String, u64>> {
    team.as_array()
        .ok_or(AppError::ComputeInvalid("settled_team"))?
        .iter()
        .map(|member| {
            Ok((
                member["slotIndex"]
                    .as_u64()
                    .ok_or(AppError::ComputeInvalid("settled_team_slot_index"))?
                    .to_string(),
                member["previousLevel"]
                    .as_u64()
                    .ok_or(AppError::ComputeInvalid("settled_team_previous_level"))?,
            ))
        })
        .collect()
}

fn is_ai_only_match(participants: &[Participant], battle: &Match) -> bool {
    battle.players.iter().all(|id| {
        participants
            .iter()
            .any(|participant| participant.player_id == *id && participant.ai)
    })
}

pub fn normalize_name(value: &str) -> AppResult<String> {
    let value = value.trim();
    if value.is_empty() || value.chars().count() > 24 || value.chars().any(char::is_control) {
        return Err(AppError::Invalid("Name must contain 1..24 characters"));
    }
    Ok(value.into())
}
pub fn normalize_code(value: &str) -> AppResult<String> {
    let code = value.trim().to_ascii_uppercase();
    if code.len() != 6 || !code.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return Err(AppError::Invalid("Invalid room code"));
    }
    Ok(code)
}
pub fn validate_player_id(value: &str) -> AppResult<()> {
    if value.is_empty()
        || value.len() > 80
        || value.starts_with("ai-")
        || !value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(AppError::Invalid("Invalid player ID"));
    }
    Ok(())
}
pub fn session_hash(value: &str) -> AppResult<String> {
    if value.len() < 24
        || value.len() > 128
        || !value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(AppError::Unauthorized);
    }
    Ok(hash_bytes(value.as_bytes()))
}
