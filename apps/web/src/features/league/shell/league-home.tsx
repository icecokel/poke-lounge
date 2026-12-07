"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { PixelButton } from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";
import { getBattlePokemonAssets } from "@/components/poke-lounge/runtime/game/battle/battle-pokemon-assets";
import type { LeagueLocale, MeView, StatusView } from "../contract";
import type { StandingsView } from "../api/league";
import { ChallengeLetter } from "./challenge-letter";
import {
  getLeagueCopy,
  LEAGUE_BADGES,
  leagueBadgeLeader,
  leagueBadgeName,
  leagueText,
} from "./copy";
import { formatKst } from "./kst";
import { leagueOpponentName } from "../npc-name";
import styles from "./league-frame.module.css";

function formatClock(seconds: number) {
  return [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(unit => String(unit).padStart(2, "0"))
    .join(":");
}

export function LeagueHome({
  locale,
  status,
  receivedAt,
  me,
  standings,
  versionMismatch,
  onGrowth,
  onResume,
  onRecords,
  onRefresh,
  onAccount,
}: {
  locale: LeagueLocale;
  status: StatusView;
  receivedAt: number;
  me: MeView;
  standings: StandingsView;
  versionMismatch: boolean;
  onGrowth(): void;
  onResume(): void;
  onRecords(): void;
  onRefresh(): void;
  onAccount(): void;
}) {
  const text = getLeagueCopy(locale);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const tick = () => setElapsed(performance.now() - receivedAt);
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [receivedAt]);
  const now = status.nowMs + elapsed;
  const season = status.season;
  const phase =
    season?.phase === "settled"
      ? "settled"
      : !season
        ? null
        : now < season.startsAtMs
          ? "scheduled"
          : season.openEnded || (season.closesAtMs !== null && now < season.closesAtMs)
            ? "open"
            : "closing";
  // Keep the received phase's countdown at zero until the player reloads.
  const target =
    season && !season.openEnded
      ? season.phase === "scheduled"
        ? season.startsAtMs
        : season.phase === "open"
          ? season.closesAtMs
          : season.settleDeadlineMs
      : null;
  const seconds = target !== null ? Math.max(0, Math.ceil((target - now) / 1000)) : 0;
  const activeAttempt = me.attempt?.status === "active";
  const activeRun = me.run?.status === "active";
  const requiredBadges = status.test?.badgesRequired ?? 8;
  const cooldownSeconds = Math.max(0, Math.ceil(((me.nextEntryAtMs ?? now) - now) / 1000));
  const canEnter =
    activeRun &&
    (me.run?.badges ?? 0) >= requiredBadges &&
    phase === "open" &&
    !activeAttempt &&
    cooldownSeconds === 0 &&
    !versionMismatch;
  const phaseLabel =
    phase === "open"
      ? leagueText(locale, "진행 중", "Open", "開催中")
      : phase === "scheduled"
        ? leagueText(locale, "시작 예정", "Scheduled", "開催予定")
        : phase === "closing"
          ? leagueText(locale, "마감됨", "Closed to entry", "入場締切")
          : leagueText(locale, "정산 완료", "Settled", "集計済み");
  const badges = me.run?.badges ?? 0;
  const name = me.user.nickname;
  const lead = name
    ? leagueText(locale, `${name}, 어서 와!`, `Welcome, ${name}!`, `${name}、ようこそ！`)
    : leagueText(locale, "어서 와, 도전자!", "Welcome, challenger!", "ようこそ、挑戦者！");
  const line = versionMismatch
    ? text.version
    : activeAttempt
      ? leagueText(
          locale,
          "도전이 진행 중이야. 이어서 싸우자!",
          "Your challenge is underway. Let's keep going!",
          "挑戦の途中だよ。続きから戦おう！",
        )
      : phase === "scheduled"
        ? leagueText(
            locale,
            "시즌이 곧 시작돼. 조금만 기다려 줘!",
            "The season starts soon. Hang tight!",
            "シーズンはもうすぐ始まるよ。少し待っててね！",
          )
        : phase !== "open"
          ? leagueText(
              locale,
              "이번 시즌 접수는 끝났어. 다음 시즌을 기다려 줘!",
              "Entries for this season are closed. See you next season!",
              "今シーズンの受付は終わったよ。次のシーズンを待っててね！",
            )
          : canEnter
            ? leagueText(
                locale,
                `배지 ${requiredBadges}개를 다 모았구나! 필드 동쪽 리그 고원의 문지기를 찾아가 봐!`,
                requiredBadges === 1
                  ? "You earned the badge! Visit the gatekeeper on the League Plateau, east of the field!"
                  : `All ${requiredBadges} badges! Visit the gatekeeper on the League Plateau, east of the field!`,
                `バッジ${requiredBadges}個そろったね！フィールドの東、リーグ高原の門番を訪ねてみよう！`,
              )
            : activeRun && cooldownSeconds > 0 && (me.run?.badges ?? 0) >= requiredBadges
              ? leagueText(
                  locale,
                  "모은 배지는 그대로야. 기다리는 동안 파티를 더 키울 수 있어!",
                  "You still have your badges. You can keep training while you wait!",
                  "集めたバッジはそのままだよ。待っている間も育成できるよ！",
                )
              : activeRun
                ? leagueText(
                    locale,
                    "필드에 나타나는 관장을 찾아 배지를 모아 봐!",
                    "Find the Gym Leaders roaming the field and collect badges!",
                    "フィールドに現れるジムリーダーを探してバッジを集めよう！",
                  )
                : leagueText(
                    locale,
                    "파트너를 골라 리그를 향한 여행을 시작해 보자!",
                    "Pick a partner and start your journey to the League!",
                    "パートナーを選んでリーグへの旅を始めよう！",
                  );
  const days = Math.floor(seconds / 86400);
  const clock = formatClock(seconds);
  const growthButton = me.run?.status !== "challenging" && (
    <PixelButton
      className={activeAttempt ? styles.secondary : styles.primary}
      disabled={!activeRun && phase !== "open"}
      onClick={onGrowth}
    >
      {activeRun ? text.continueGrowth : text.grow}
      <ChevronRight size={18} aria-hidden="true" />
    </PixelButton>
  );
  // Entering the League happens in the field, at the plateau's gatekeeper; home only resumes.
  const resumeButton = activeAttempt && (
    <PixelButton className={styles.primary} disabled={versionMismatch} onClick={onResume}>
      {text.resume}
      <ChevronRight size={18} aria-hidden="true" />
    </PixelButton>
  );
  return (
    <>
      <div className={styles.content}>
        <header className={styles.menuIntro}>
          <h2 className={styles.panelTitle}>{lead}</h2>
          <p className={styles.meta}>{line}</p>
        </header>
        {versionMismatch && (
          <div role="alert" className={styles.panel}>
            <p className={styles.message}>{text.version}</p>
            <PixelButton className={styles.primary} onClick={() => window.location.reload()}>
              {text.refresh}
            </PixelButton>
          </div>
        )}
        {me.attempt?.status === "expired" && (
          <p role="status" className={styles.meta}>
            {text.expired}
          </p>
        )}
        {me.attempt?.status === "void" && (
          <p role="status" className={styles.meta}>
            {text.retired}
          </p>
        )}
        {status.isGuest && <p className={styles.meta}>{text.guestAccountNotice}</p>}
        <section className={styles.panel} aria-labelledby="league-trainer-card">
          <h2 id="league-trainer-card" className={styles.panelTitle}>
            <span>{name ?? text.unnamed}</span>
            <PixelButton className={styles.small} onClick={onAccount}>
              {text.account}
            </PixelButton>
          </h2>
          {/* The Johto half of the HG trainer card's badge page, at its original pixel size. */}
          <div className={styles.badgeCase}>
            <div className={styles.badgeBand}>
              <div className={styles.badgeBoard}>
                {/* eslint-disable-next-line @next/next/no-img-element -- pixel art is scaled by whole pixels */}
                <img
                  className={styles.emblem}
                  data-earned={badges >= 8}
                  src="/assets/poke-lounge/league/trainer-card/emblem.png"
                  alt=""
                  width={56}
                  height={72}
                  draggable={false}
                />
                <ul className={styles.badges} aria-label={`${text.badges} ${badges}/8`}>
                  {LEAGUE_BADGES.map(({ key, leader }, index) => (
                    <li
                      key={key}
                      className={styles.badgeSlot}
                      data-earned={index < badges}
                      style={{
                        left: `calc(${55 + (index % 4) * 48}px * var(--scale))`,
                        top: `calc(${6 + Math.floor(index / 4) * 40}px * var(--scale))`,
                      }}
                    >
                      <span className="sr-only">
                        {`${leagueBadgeLeader(index, locale)} · ${leagueBadgeName(index, locale)} ${index < badges ? text.badgeEarned : text.badgeMissing}`}
                      </span>
                      {/* eslint-disable-next-line @next/next/no-img-element -- pixel art is scaled by whole pixels */}
                      <img
                        className={styles.face}
                        src={`/assets/poke-lounge/league/trainer-card/faces/${leader}.png`}
                        alt=""
                        width={42}
                        height={36}
                        draggable={false}
                      />
                      {/* eslint-disable-next-line @next/next/no-img-element -- pixel art is scaled by whole pixels */}
                      <img
                        className={styles.badge}
                        src={`/assets/poke-lounge/league/badges/${key}.png`}
                        alt=""
                        width={24}
                        height={24}
                        draggable={false}
                      />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
          <p className={styles.meta}>
            <span className="inline-block">
              {text.badges} {badges}/8
            </span>
            {" · "}
            <span className="inline-block">
              {text.bestRank}: {me.best?.bestRank ?? "—"}
            </span>
          </p>
          <div className={styles.actions}>
            {resumeButton}
            {growthButton}
          </div>
          {activeRun && !activeAttempt && !versionMismatch && phase === "open" && (
            <p className={styles.hint}>{text.gatekeeperGuide}</p>
          )}
          {!canEnter && !activeAttempt && (
            <p className={styles.hint} role={cooldownSeconds > 0 ? "timer" : undefined}>
              {versionMismatch
                ? text.version
                : phase !== "open"
                  ? text.closed
                  : cooldownSeconds > 0
                    ? leagueText(
                        locale,
                        `다시 입장까지 ${formatClock(cooldownSeconds)}`,
                        `Re-entry in ${formatClock(cooldownSeconds)}`,
                        `再入場まで ${formatClock(cooldownSeconds)}`,
                      )
                    : leagueText(
                        locale,
                        `배지 ${requiredBadges}개가 필요합니다(현재 ${badges})`,
                        `${requiredBadges === 8 ? "Eight" : requiredBadges} ${requiredBadges === 1 ? "badge" : "badges"} required (currently ${badges}).`,
                        `バッジ${requiredBadges}個が必要です（現在${badges}個）。`,
                      )}
            </p>
          )}
          <ChallengeLetter locale={locale} sender={name ?? undefined} />
        </section>
        <section className={styles.panel} aria-labelledby="league-season">
          <h2 id="league-season" className={styles.panelTitle}>
            <span>
              {season?.displayName[locale] ?? "—"}
              {season?.openEnded && ` · ${text.noDeadline}`}
            </span>
            <span className={styles.tag} data-tone={phase === "open" ? undefined : "muted"}>
              {season ? phaseLabel : text.closed}
            </span>
          </h2>
          {season && (
            <>
              {season.openEnded && <p className={styles.meta}>{text.preLeagueReset}</p>}
              {!season.openEnded && phase !== "settled" && (
                <div>
                  <p className={styles.meta}>
                    {phase === "scheduled"
                      ? leagueText(locale, "시작까지", "Starts in", "開始まで")
                      : phase === "open"
                        ? leagueText(locale, "접수 마감까지", "Entries close in", "受付締切まで")
                        : leagueText(locale, "정산까지", "Settles in", "集計まで")}
                  </p>
                  <p role="timer" className={styles.countdown}>
                    {days > 0 && leagueText(locale, `${days}일 `, `${days}d `, `${days}日 `)}
                    {clock}
                  </p>
                </div>
              )}
              <p className={styles.meta}>
                <span className="inline-block">
                  {season.openEnded && `${leagueText(locale, "시작", "Started", "開始")} `}
                  {formatKst(season.startsAtMs, locale)}
                </span>
                {season.closesAtMs !== null && (
                  <>
                    {" → "}
                    <span className="inline-block">{formatKst(season.closesAtMs, locale)}</span>
                  </>
                )}
                {season.settleDeadlineMs !== null && (phase === "open" || phase === "closing") && (
                  <>
                    <br />
                    {phase === "closing" && (
                      <>{leagueText(locale, "마감됨", "Closed", "入場締切")} — </>
                    )}
                    {leagueText(
                      locale,
                      "진행 중 도전 인정 기한",
                      "active challenges accepted until",
                      "進行中の挑戦の受付期限",
                    )}{" "}
                    <span className="inline-block">
                      {formatKst(season.settleDeadlineMs, locale)}
                    </span>
                  </>
                )}
              </p>
              {target !== null && phase !== "settled" && seconds === 0 && (
                <div className={styles.actions}>
                  <p role="status" className={styles.meta}>
                    {leagueText(
                      locale,
                      `${season.phase === "scheduled" ? "시작" : season.phase === "open" ? "마감" : "정산"} 시각이 지났습니다. 새 상태를 확인하려면 다시 불러오세요`,
                      `The ${season.phase === "scheduled" ? "start" : season.phase === "open" ? "entry closing" : "settlement"} time has passed. Reload to check the latest status.`,
                      `${season.phase === "scheduled" ? "開始" : season.phase === "open" ? "締切" : "集計"}時刻を過ぎました。最新の状態を確認するには再読み込みしてください。`,
                    )}
                  </p>
                  <PixelButton className={styles.secondary} onClick={onRefresh}>
                    {leagueText(locale, "다시 불러오기", "Reload", "再読み込み")}
                  </PixelButton>
                </div>
              )}
            </>
          )}
        </section>
        <section className={styles.panel} aria-labelledby="league-standings">
          <h2 id="league-standings" className={styles.panelTitle}>
            <span>{text.standings}</span>
            <PixelButton className={styles.small} onClick={onRecords}>
              {text.records}
            </PixelButton>
          </h2>
          <ol className={styles.standings}>
            {standings.entries.slice(0, 5).map(entry => (
              <li className={styles.standing} key={entry.position} data-position={entry.position}>
                <span className={styles.rank}>{entry.position}</span>
                <span className={styles.standingName}>
                  {leagueOpponentName(entry, locale)}
                  {entry.kind === "npc" && <small>NPC</small>}
                </span>
                <span
                  className={styles.party}
                  aria-label={leagueText(locale, "등록 파티", "Registered party", "登録パーティ")}
                >
                  {entry.publicParty.map((member, index) => {
                    const sprite = getBattlePokemonAssets(member.speciesId).front;
                    const columns = sprite.columns ?? 16,
                      rows = sprite.rows ?? 16;
                    return (
                      <span
                        key={index}
                        title={`#${member.speciesId} Lv${member.level}`}
                        className={styles.sprite}
                        style={{
                          backgroundImage: `url(${sprite.path})`,
                          backgroundSize: `${columns * 100}% ${rows * 100}%`,
                          backgroundPosition: `${((sprite.frame % columns) / (columns - 1)) * 100}% ${(Math.floor(sprite.frame / columns) / (rows - 1)) * 100}%`,
                        }}
                      />
                    );
                  })}
                </span>
              </li>
            ))}
          </ol>
        </section>
        <p className={styles.hint}>{text.disclosure}</p>
      </div>
    </>
  );
}
