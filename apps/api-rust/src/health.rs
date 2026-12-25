//! Checks the stack once a minute and keeps the results for 30 days.
//!
//! The history is plain files beside the API log, not database rows: it has to survive exactly the
//! outages it records. When the API itself is down nothing is written, and the gap shows it.
use crate::{compute::Compute, data::Data, league::League, repository::Repository};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs, io,
    io::Write,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::{Path, PathBuf},
    process::{Command, ExitCode},
    sync::Arc,
    time::{Duration, Instant},
};
use time::{Date, OffsetDateTime, UtcOffset, format_description::well_known::Rfc3339};
use tokio_util::sync::CancellationToken;

const INTERVAL: Duration = Duration::from_secs(60);
const CHECK_TIMEOUT: Duration = Duration::from_secs(5);
const RETENTION_DAYS: i64 = 30;
/// Deploys restart the API within this time, so a shorter silence is not an outage.
const GAP: time::Duration = time::Duration::minutes(3);

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    #[serde(with = "time::serde::rfc3339")]
    at: OffsetDateTime,
    /// Services that did not answer; empty when everything is healthy.
    failed: Vec<String>,
    /// Response time of each service that answered.
    ms: BTreeMap<String, u64>,
    memory_free_mb: Option<u64>,
    load: Option<f64>,
    disk_used_percent: Option<u8>,
    uptime_s: u64,
    release: String,
}

pub struct Monitor {
    pub repository: Repository,
    pub compute: Compute,
    pub data: Data,
    pub league: Option<Arc<League>>,
    pub started: Instant,
    pub release: String,
}

fn directory() -> Option<PathBuf> {
    std::env::var_os("RUST_API_LOG_DIR").map(|root| PathBuf::from(root).join("health"))
}

/// Korean time, so a file covers the day the operator means.
fn now() -> OffsetDateTime {
    let offset = UtcOffset::from_hms(9, 0, 0).expect("valid offset");
    OffsetDateTime::now_utc().to_offset(offset)
}

impl Monitor {
    pub fn spawn(self, shutdown: CancellationToken) {
        let Some(directory) = directory() else {
            return;
        };
        let web = std::env::var("HEALTH_WEB_URL")
            .ok()
            .filter(|url| !url.is_empty());
        tokio::spawn(async move {
            // The web server starts after the API; give a deploy time to finish first.
            let first = tokio::time::Instant::now() + INTERVAL;
            let mut timer = tokio::time::interval_at(first, INTERVAL);
            timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            let client = reqwest::Client::new();
            let mut write_failed = false;
            loop {
                tokio::select! {
                    biased;
                    _ = shutdown.cancelled() => break,
                    _ = timer.tick() => {}
                }
                let mut record = tokio::select! {
                    biased;
                    _ = shutdown.cancelled() => break,
                    record = self.check(&client, web.as_deref()) => record,
                };
                let directory = directory.clone();
                let written = tokio::task::spawn_blocking(move || {
                    read_host(&mut record, &directory);
                    append(&directory, &record)
                })
                .await
                .unwrap_or_else(|error| Err(io::Error::other(error)));
                match written {
                    Ok(()) => write_failed = false,
                    Err(error) if !write_failed => {
                        write_failed = true;
                        tracing::warn!(event = "health.write_failed", io_kind = ?error.kind());
                    }
                    Err(_) => {}
                }
            }
        });
    }

    async fn check(&self, client: &reqwest::Client, web: Option<&str>) -> Record {
        let results = tokio::join!(
            probe("redis", async { self.repository.now().await.is_ok() }),
            probe("database", async { self.data.ready().await.is_ok() }),
            probe("battle-worker", async {
                self.compute.ready().await.is_ok()
            }),
            async {
                let league = self.league.as_ref()?;
                Some(probe("league-judge", league.judge.answers()).await)
            },
            async {
                let request = client.get(web?).send();
                let answers = async { request.await.is_ok_and(|r| r.status().is_success()) };
                Some(probe("web", answers).await)
            },
        );
        let mut record = Record {
            at: now(),
            failed: Vec::new(),
            ms: BTreeMap::new(),
            memory_free_mb: None,
            load: None,
            disk_used_percent: None,
            uptime_s: self.started.elapsed().as_secs(),
            release: self.release.clone(),
        };
        let (redis, database, worker, judge, web) = results;
        for (name, ms) in [Some(redis), Some(database), Some(worker), judge, web]
            .into_iter()
            .flatten()
        {
            match ms {
                Some(ms) => {
                    record.ms.insert(name.into(), ms);
                }
                None => record.failed.push(name.into()),
            }
        }
        record
    }
}

async fn probe(
    name: &'static str,
    answers: impl Future<Output = bool>,
) -> (&'static str, Option<u64>) {
    let started = Instant::now();
    let ok = tokio::time::timeout(CHECK_TIMEOUT, answers)
        .await
        .unwrap_or(false);
    (name, ok.then(|| started.elapsed().as_millis() as u64))
}

/// Memory and load are the host's: containers share its /proc.
fn read_host(record: &mut Record, directory: &Path) {
    record.memory_free_mb = fs::read_to_string("/proc/meminfo").ok().and_then(|text| {
        let line = text
            .lines()
            .find(|line| line.starts_with("MemAvailable:"))?;
        Some(line.split_whitespace().nth(1)?.parse::<u64>().ok()? / 1024)
    });
    record.load = fs::read_to_string("/proc/loadavg")
        .ok()
        .and_then(|text| text.split_whitespace().next()?.parse().ok());
    // The log volume lives on the host's disk, like the database.
    record.disk_used_percent = Command::new("df")
        .arg("--output=pcent")
        .arg(directory.parent().unwrap_or(directory))
        .output()
        .ok()
        .and_then(|output| {
            let text = String::from_utf8(output.stdout).ok()?;
            text.lines()
                .nth(1)?
                .trim()
                .trim_end_matches('%')
                .parse()
                .ok()
        });
}

fn append(directory: &Path, record: &Record) -> io::Result<()> {
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(directory)?;
    let path = directory.join(format!("{}.jsonl", record.at.date()));
    if !path.exists() {
        remove_expired(directory, record.at.date())?;
    }
    let mut line = serde_json::to_vec(record)?;
    line.push(b'\n');
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .mode(0o600)
        .open(path)?
        .write_all(&line)
}

fn remove_expired(directory: &Path, today: Date) -> io::Result<()> {
    // ISO dates sort as text.
    let oldest = format!("{}.jsonl", today - time::Duration::days(RETENTION_DAYS));
    for path in files(directory)? {
        if path.file_name().is_some_and(|name| name < oldest.as_str()) {
            fs::remove_file(path)?;
        }
    }
    Ok(())
}

fn files(directory: &Path) -> io::Result<Vec<PathBuf>> {
    let mut files = fs::read_dir(directory)?
        .map(|entry| entry.map(|entry| entry.path()))
        .collect::<io::Result<Vec<_>>>()?;
    files.retain(|path| {
        path.extension()
            .is_some_and(|extension| extension == "jsonl")
    });
    files.sort();
    Ok(files)
}

/// `poke-lounge-api-rust health`: the latest check, each day and every outage of the last 30 days.
/// Exits with an error when the server is unhealthy now.
pub fn report() -> ExitCode {
    let mut records: Vec<Record> = Vec::new();
    for path in directory()
        .and_then(|directory| files(&directory).ok())
        .unwrap_or_default()
    {
        let text = fs::read_to_string(path).unwrap_or_default();
        // A crash can leave one unfinished line; the rest of the day still counts.
        records.extend(text.lines().filter_map(|l| serde_json::from_str(l).ok()));
    }
    let Some(last) = records.last() else {
        println!("저장된 헬스 기록이 없습니다.");
        return ExitCode::FAILURE;
    };
    let stale = now() - last.at > GAP;
    let healthy = last.failed.is_empty() && !stale;
    let state = if stale {
        "기록 멈춤".into()
    } else if healthy {
        "정상".into()
    } else {
        format!("이상 ({})", last.failed.join(", "))
    };
    println!("현재 상태: {state} · 마지막 확인 {}", clock(last.at));
    for (name, ms) in &last.ms {
        println!("  {name:<14} {ms}ms");
    }
    let show = |value: Option<String>| value.unwrap_or_else(|| "?".into());
    println!(
        "  메모리 여유 {}MB · 부하 {} · 디스크 사용 {}%",
        show(last.memory_free_mb.map(|v| v.to_string())),
        show(last.load.map(|v| v.to_string())),
        show(last.disk_used_percent.map(|v| v.to_string())),
    );

    println!("\n날짜별 (확인 횟수 / 이상)");
    let mut days: BTreeMap<Date, (u32, u32)> = BTreeMap::new();
    for record in &records {
        let day = days.entry(record.at.date()).or_default();
        day.0 += 1;
        day.1 += u32::from(!record.failed.is_empty());
    }
    for (day, (checks, failures)) in days {
        println!("  {day}  {checks:>4} / {failures}");
    }

    println!("\n문제 구간");
    let mut found = false;
    let mut outage: Option<(OffsetDateTime, &[String])> = None;
    let mut previous: Option<&Record> = None;
    for record in &records {
        let gap = previous.filter(|previous| record.at - previous.at > GAP);
        if let Some((from, failed)) = outage
            && (gap.is_some() || record.failed != failed)
        {
            let until = gap.map_or(record.at, |previous| previous.at);
            println!(
                "  {} ~ {}  {}",
                clock(from),
                clock(until),
                failed.join(", ")
            );
            outage = None;
        }
        if let Some(previous) = gap {
            found = true;
            println!(
                "  {} ~ {}  기록 없음 (API 또는 서버 중단)",
                clock(previous.at),
                clock(record.at)
            );
        }
        if outage.is_none() && !record.failed.is_empty() {
            found = true;
            outage = Some((record.at, &record.failed));
        }
        previous = Some(record);
    }
    if let Some((from, failed)) = outage {
        println!("  {} ~ 진행 중  {}", clock(from), failed.join(", "));
    }
    if !found {
        println!("  없음");
    }
    if healthy {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}

fn clock(at: OffsetDateTime) -> String {
    let text = at.format(&Rfc3339).unwrap_or_default();
    text.get(..19).unwrap_or(&text).replace('T', " ")
}
