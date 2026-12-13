"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import {
  Badge,
  BadgeCase,
  Button,
  Heading,
  Inline,
  ItemList,
  ListRow,
  Notice,
  Panel,
  SectionHeader,
  Text,
} from "@/components/poke-lounge/ui-kit";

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
import { getDexCopy } from "../dex/copy";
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
  onDex,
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
  onDex(): void;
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
    <Button
      variant={activeAttempt ? "secondary" : "primary"}
      size="large"
      full
      disabled={!activeRun && phase !== "open"}
      onClick={onGrowth}
    >
      {activeRun ? text.continueGrowth : text.grow}
      <ChevronRight size={18} aria-hidden="true" />
    </Button>
  );
  // Entering the League happens in the field, at the plateau's gatekeeper; home only resumes.
  const resumeButton = activeAttempt && (
    <Button variant="primary" size="large" full disabled={versionMismatch} onClick={onResume}>
      {text.resume}
      <ChevronRight size={18} aria-hidden="true" />
    </Button>
  );
  return (
    <>
      <div className={styles.content}>
        <header className={styles.menuIntro}>
          <Heading>{lead}</Heading>
          <p className={styles.meta}>{line}</p>
        </header>
        {versionMismatch && (
          <Panel padding={3} className={styles.actions}>
            <Notice tone="danger">{text.version}</Notice>
            <Button variant="primary" size="large" full onClick={() => window.location.reload()}>
              {text.refresh}
            </Button>
          </Panel>
        )}
        {me.attempt?.status === "expired" && <Notice tone="warning">{text.expired}</Notice>}
        {me.attempt?.status === "void" && <Notice tone="warning">{text.retired}</Notice>}
        {status.isGuest && <p className={styles.meta}>{text.guestAccountNotice}</p>}
        <Panel padding={3} asChild>
          <section className={styles.contentPanel} aria-labelledby="league-trainer-card">
            <SectionHeader
              headingId="league-trainer-card"
              title={name ?? text.unnamed}
              action={
                <Button size="small" onClick={onAccount}>
                  {text.account}
                </Button>
              }
            />
            <BadgeCase
              staggered
              label={`${text.badges} ${badges}/8`}
              badges={LEAGUE_BADGES.map(({ key, leader }, index) => ({
                name: key,
                image: `/assets/poke-lounge/league/badges/${key}.png`,
                leader: `/assets/poke-lounge/league/trainer-card/faces/${leader}.png`,
                earned: index < badges,
                label: `${leagueBadgeLeader(index, locale)} · ${leagueBadgeName(index, locale)} ${index < badges ? text.badgeEarned : text.badgeMissing}`,
              }))}
            />
            <p className={styles.meta}>
              <span className="inline-block">
                {text.bestRank}: {me.best?.bestRank ?? "—"}
              </span>
            </p>
            <div className={styles.actionRow}>
              <div className={styles.actions}>
                {resumeButton}
                {growthButton}
              </div>
              <ChallengeLetter locale={locale} sender={name ?? undefined} />
            </div>
            {activeRun && !activeAttempt && !versionMismatch && phase === "open" && (
              <p className={styles.hint}>{text.gatekeeperGuide}</p>
            )}
            {/* Missing badges show in the badge row above, so only other reasons are written out. */}
            {!canEnter &&
              !activeAttempt &&
              (versionMismatch || phase !== "open" || cooldownSeconds > 0) && (
                <p className={styles.hint} role={cooldownSeconds > 0 ? "timer" : undefined}>
                  {versionMismatch
                    ? text.version
                    : phase !== "open"
                      ? text.closed
                      : leagueText(
                          locale,
                          `다시 입장까지 ${formatClock(cooldownSeconds)}`,
                          `Re-entry in ${formatClock(cooldownSeconds)}`,
                          `再入場まで ${formatClock(cooldownSeconds)}`,
                        )}
                </p>
              )}
          </section>
        </Panel>
        <Panel padding={3} asChild>
          <section className={styles.contentPanel} aria-labelledby="league-season">
            <SectionHeader
              headingId="league-season"
              title={
                <>
                  {season?.displayName[locale] ?? "—"}
                  {season?.openEnded && ` · ${text.noDeadline}`}
                </>
              }
              action={
                <Badge tone={phase === "open" ? "success" : "neutral"}>
                  {season ? phaseLabel : text.closed}
                </Badge>
              }
            />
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
                  {season.settleDeadlineMs !== null &&
                    (phase === "open" || phase === "closing") && (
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
                    <Button variant="secondary" onClick={onRefresh}>
                      {leagueText(locale, "다시 불러오기", "Reload", "再読み込み")}
                    </Button>
                  </div>
                )}
              </>
            )}
          </section>
        </Panel>
        <Panel padding={3} asChild>
          <section className={styles.contentPanel} aria-labelledby="league-standings">
            <SectionHeader
              headingId="league-standings"
              title={text.standings}
              action={
                <Inline gap={2} justify="end">
                  <Button size="small" onClick={onDex}>
                    {getDexCopy(locale).open}
                  </Button>
                  <Button size="small" onClick={onRecords}>
                    {text.records}
                  </Button>
                </Inline>
              }
            />
            <ItemList as="ol" className={styles.standings}>
              {standings.entries.slice(0, 5).map(entry => (
                <ListRow
                  className={styles.standing}
                  key={entry.position}
                  data-position={entry.position}
                  leading={<span className={styles.rank}>{entry.position}</span>}
                  title={
                    <span className={styles.standingName}>
                      {leagueOpponentName(entry, locale)}
                      {entry.kind === "npc" && <small>NPC</small>}
                    </span>
                  }
                  description={
                    <span
                      className={styles.party}
                      aria-label={leagueText(
                        locale,
                        "등록 파티",
                        "Registered party",
                        "登録パーティ",
                      )}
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
                  }
                />
              ))}
            </ItemList>
          </section>
        </Panel>
        <Text size="small" tone="muted">
          {text.disclosure}
        </Text>
      </div>
    </>
  );
}
