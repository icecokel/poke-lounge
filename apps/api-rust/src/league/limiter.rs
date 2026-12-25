use super::error::{LeagueError, Result};
use serde_json::json;
use std::{
    collections::HashMap,
    net::IpAddr,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use uuid::Uuid;

pub(super) fn first_this_second(slot: &AtomicU64) -> bool {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs());
    slot.fetch_max(now, Ordering::Relaxed) < now
}

#[derive(Clone, Copy)]
pub enum Kind {
    Read,
    Growth,
    Mint,
    Badge,
    Save,
    Entry,
    Match,
    Dex,
}
struct Budget {
    since: Instant,
    touched: Instant,
    all: u32,
    entries: u32,
    matches: u32,
    growth: [u32; 5],
}
#[derive(Default)]
pub struct Limiter(Mutex<HashMap<Subject, Budget>>);
#[derive(Eq, PartialEq, Hash)]
enum Subject {
    User(Uuid),
    Ip(IpAddr),
}
impl Limiter {
    pub fn check(&self, user: Uuid, kind: Kind) -> Result<()> {
        self.check_subject(Subject::User(user), kind)
    }
    pub fn check_ip(&self, ip: IpAddr) -> Result<()> {
        self.check_subject(Subject::Ip(ip), Kind::Read)
    }
    fn check_subject(&self, subject: Subject, kind: Kind) -> Result<()> {
        let mut table = self.0.lock().map_err(|_| LeagueError::unavailable())?;
        let now = Instant::now();
        table.retain(|_, b| now.duration_since(b.touched) < Duration::from_secs(600));
        let b = table.entry(subject).or_insert(Budget {
            since: now,
            touched: now,
            all: 0,
            entries: 0,
            matches: 0,
            growth: [0; 5],
        });
        if now.duration_since(b.since) >= Duration::from_secs(60) {
            *b = Budget {
                since: now,
                touched: now,
                all: 0,
                entries: 0,
                matches: 0,
                growth: [0; 5],
            };
        }
        b.touched = now;
        b.all = b.all.saturating_add(1);
        match kind {
            Kind::Entry => b.entries = b.entries.saturating_add(1),
            Kind::Match => b.matches = b.matches.saturating_add(1),
            Kind::Growth => b.growth[0] = b.growth[0].saturating_add(1),
            Kind::Badge => b.growth[2] = b.growth[2].saturating_add(1),
            Kind::Mint => b.growth[1] = b.growth[1].saturating_add(1),
            Kind::Save => b.growth[3] = b.growth[3].saturating_add(1),
            Kind::Dex => b.growth[4] = b.growth[4].saturating_add(1),
            Kind::Read => (),
        }
        let over_kind_limit = match kind {
            Kind::Growth => b.growth[0] > 6,
            Kind::Mint => b.growth[1] > 12,
            Kind::Badge => b.growth[2] > 8,
            Kind::Save => b.growth[3] > 8,
            Kind::Dex => b.growth[4] > 6,
            Kind::Entry => b.entries > 3,
            Kind::Match => b.matches > 6,
            Kind::Read => false,
        };
        if over_kind_limit || b.all > 30 {
            let error = LeagueError::new(429, "LEAGUE_RATE_LIMITED");
            return Err(if matches!(kind, Kind::Save) {
                let remaining = Duration::from_secs(60).saturating_sub(now.duration_since(b.since));
                error.detail(json!({"retryAfterMs": remaining.as_millis().max(1)}))
            } else {
                error
            });
        }
        Ok(())
    }
}
