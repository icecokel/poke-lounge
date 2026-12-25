"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Badge, Button, Notice, Panel, SectionHeader, Text } from "../../../ui-kit";
import { MobileTaskScreen } from "../../../mobile/mobile-task-screen";
import type { PokeLoungeCopy, PokeLoungeLocale } from "../../../poke-lounge-copy";
import { localizeRuntimeText } from "../i18n/runtime-game-localization";
import { getTournamentCopy } from "../tournament/tournament-copy";
import {
  formatTournamentScore,
  type TournamentResultPanelViewModel,
  type TournamentResultRow,
} from "../tournament/tournament-result-view-model";

export function TournamentResultPanel({
  copy,
  locale,
  onClose,
  onLobby,
  onNewGame,
  panel,
  startNotice,
}: {
  copy: PokeLoungeCopy;
  locale: PokeLoungeLocale;
  /** Present only for the "previous round" replay, which also gets its own title. */
  onClose?(): void;
  onLobby(): void;
  onNewGame(): void;
  panel: TournamentResultPanelViewModel;
  /** The next round's start, which this panel would otherwise cover. */
  startNotice?: ReactNode;
}) {
  const final = panel.final;
  // The field viewport is short on every layout (the game is a narrow column even on desktop),
  // so non-final panels render over the whole game root rather than inside the field.
  const [rootTarget, setRootTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (final) return;
    setRootTarget(document.querySelector<HTMLElement>("[data-testid='poke-lounge-page']"));
  }, [final]);
  const labels = getTournamentResultTableLabels(locale);
  const title = onClose
    ? localizeRuntimeText("지난 라운드 결과", locale)
    : localizeRuntimeText(panel.title, locale);
  const roundWinnerLabel = panel.roundWinnerLabel
    ? localizeRuntimeText(panel.roundWinnerLabel, locale)
    : null;
  const rankingLabel = localizeRuntimeText(panel.rankingLabel, locale);
  const statusLabel = final
    ? localizeRuntimeText(panel.nextActionLabel, locale)
    : getTournamentCopy(locale).round.resultWaiting;
  const actions = (
    <div className="grid grid-cols-2 gap-3">
      <Button onClick={onLobby}>{copy.resultLobby}</Button>
      <Button variant="primary" onClick={onNewGame}>
        {copy.resultNewGame}
      </Button>
    </div>
  );

  const section = (
    <section
      className={
        final
          ? "text-left leading-[1.6] text-ink [overflow-wrap:anywhere]"
          : "pointer-events-auto absolute top-3 left-1/2 z-[900] box-border max-h-[calc(100%-24px)] w-[min(calc(100%-24px),720px)] -translate-x-1/2 touch-pan-y overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border-[3px] border-ink bg-paper p-3 text-left leading-[1.6] text-ink shadow-[var(--pl-kit-lift)] [overflow-wrap:anywhere] focus-visible:outline-3 focus-visible:outline-focus focus-visible:-outline-offset-5"
      }
      data-poke-lounge-tournament-result="true"
      aria-label={final ? undefined : title}
      tabIndex={final ? undefined : 0}
      // Keep native keyboard scrolling without passing arrows/Space to the field.
      // Runtime key-up uses capture, so releasing a previously held key still works.
      onKeyDown={event => event.stopPropagation()}
    >
      {!final ? (
        <SectionHeader
          title={title}
          icon={
            <span aria-hidden="true" className="text-forest">
              ★
            </span>
          }
          action={
            onClose && (
              <Button size="small" onClick={onClose}>
                {copy.settingsClose}
              </Button>
            )
          }
        />
      ) : null}
      <div className="mt-2 grid gap-3">
        {startNotice}
        {panel.opponentsLeft ? (
          <Notice announce={false}>{getTournamentCopy(locale).round.opponentsLeft}</Notice>
        ) : null}
        {roundWinnerLabel ? (
          <Panel tone="gold" padding={2}>
            <Text className="text-sm font-bold">{roundWinnerLabel}</Text>
          </Panel>
        ) : null}
        <div className="overflow-hidden rounded-lg border border-line">
          <table
            className="w-full table-fixed border-collapse text-sm"
            data-poke-lounge-tournament-result-table="true"
          >
            <caption className="border-b border-line bg-soft px-3 py-1 text-left text-xs sm:py-2 font-black text-ink-muted">
              {rankingLabel}
            </caption>
            <thead className="bg-forest text-xs text-paper">
              <tr>
                <th className="w-[24%] border-r border-line px-1 py-1 text-center whitespace-nowrap sm:w-[18%] sm:py-2 sm:px-2">
                  {labels.rank}
                </th>
                <th className="w-[44%] border-r border-line px-1 py-1 text-left sm:py-2 sm:w-[40%] sm:px-2">
                  {labels.trainer}
                </th>
                <th className="hidden w-[20%] border-r border-line px-2 py-1 text-right sm:py-2 sm:table-cell">
                  {labels.roundScore}
                </th>
                <th className="hidden w-[22%] px-2 py-1 text-right sm:py-2 sm:table-cell">
                  {labels.cumulativeScore}
                </th>
                <th className="w-[32%] px-1 py-1 text-right sm:py-2 sm:hidden">{labels.score}</th>
              </tr>
            </thead>
            <tbody>
              {panel.rows.map(function mapResultRow(row, index) {
                const roundScore = formatTournamentScore(row.roundScore);
                const cumulativeScore = formatTournamentScore(row.cumulativeScore);
                return (
                  <tr
                    key={`${row.rank}-${row.displayName}-${index}`}
                    className="border-t border-line odd:bg-paper even:bg-soft data-[champion=true]:bg-butter"
                    data-champion={row.champion}
                  >
                    <td className="border-r border-line px-1 py-1 text-center whitespace-nowrap sm:py-2 font-black sm:px-2">
                      {row.left ? labels.left : formatTournamentResultRank(row, locale)}
                    </td>
                    <td className="border-r border-line px-1 py-1 font-bold sm:px-2 sm:py-2">
                      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                        {row.champion ? <Badge tone="warning">{labels.champion}</Badge> : null}
                        <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">
                          {localizeRuntimeText(row.displayName, locale)}
                        </span>
                      </span>
                    </td>
                    <td className="hidden border-r border-line px-2 py-1 text-right sm:py-2 font-bold tabular-nums sm:table-cell">
                      +{roundScore}
                    </td>
                    <td className="hidden px-2 py-1 text-right sm:py-2 font-black tabular-nums sm:table-cell">
                      {cumulativeScore}
                    </td>
                    <td className="px-1 py-1 text-right sm:py-2 tabular-nums sm:hidden">
                      <span className="block text-xs font-bold">
                        {labels.roundScore} +{roundScore}
                      </span>
                      <strong className="block text-xs">
                        {labels.cumulativeScore} {cumulativeScore}
                      </strong>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!onClose ? <Notice announce={false}>{statusLabel}</Notice> : null}
      </div>
    </section>
  );

  return final ? (
    <MobileTaskScreen
      title={title}
      name="tournament-result"
      backLabel={copy.resultLobby}
      footer={actions}
    >
      {section}
    </MobileTaskScreen>
  ) : rootTarget ? (
    createPortal(section, rootTarget)
  ) : (
    section
  );
}

function formatTournamentResultRank(row: TournamentResultRow, locale: PokeLoungeLocale): string {
  if (locale === "en-US") return `${row.tied ? "Tied " : ""}#${row.rank}`;
  if (locale === "ja-JP") return `${row.tied ? "同率 " : ""}${row.rank}位`;
  return `${row.tied ? "공동 " : ""}${row.rank}위`;
}

function getTournamentResultTableLabels(locale: PokeLoungeLocale) {
  if (locale === "en-US") {
    return {
      champion: "Overall champion",
      cumulativeScore: "Total",
      left: "Left",
      rank: "Rank",
      roundScore: "Round",
      score: "Score",
      trainer: "Trainer",
    };
  }

  if (locale === "ja-JP") {
    return {
      champion: "総合優勝",
      cumulativeScore: "累計",
      left: "退出",
      rank: "順位",
      roundScore: "今回",
      score: "得点",
      trainer: "トレーナー",
    };
  }

  return {
    champion: "최종 우승",
    cumulativeScore: "누적",
    left: "나감",
    rank: "순위",
    roundScore: "이번",
    score: "점수",
    trainer: "트레이너",
  };
}
