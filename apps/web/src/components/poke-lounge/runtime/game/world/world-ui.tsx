"use client";

import { useSyncExternalStore } from "react";
import type { PokeLoungeCopy } from "../../../poke-lounge-copy";
import { RoundStartNotice } from "../round/round-start-notice";
import type { GameStateStore } from "../state/game-state-store";
import { TournamentResultPanel } from "./tournament-result-panel";
import type { WorldUiSnapshot, WorldUiStore } from "./world-ui-store";
import { PixelPanel } from "../../../ui/poke-lounge-ui-primitives";
import { TournamentBracketPanel } from "../tournament/tournament-bracket-panel";
import { localizeRuntimeText } from "../i18n/runtime-game-localization";

export function WorldUiLayer({
  copy,
  gameStateStore,
  onResultLobby,
  onResultNewGame,
  uiStore,
}: {
  copy: PokeLoungeCopy;
  gameStateStore: GameStateStore;
  onResultLobby(): void;
  onResultNewGame(): void;
  uiStore: WorldUiStore;
}) {
  const rawUi = useSyncExternalStore(uiStore.subscribe, uiStore.getSnapshot, uiStore.getSnapshot);
  const ui: WorldUiSnapshot = {
    ...rawUi,
    areaAnnouncement: rawUi.areaAnnouncement
      ? localizeRuntimeText(rawUi.areaAnnouncement, copy.locale)
      : null,
    interactionPrompt: rawUi.interactionPrompt
      ? localizeRuntimeText(rawUi.interactionPrompt, copy.locale)
      : null,
    fieldMessage: rawUi.fieldMessage ? localizeRuntimeText(rawUi.fieldMessage, copy.locale) : null,
    nurseMessage: rawUi.nurseMessage ? localizeRuntimeText(rawUi.nurseMessage, copy.locale) : null,
    tournamentAnnouncement: rawUi.tournamentAnnouncement
      ? localizeRuntimeText(rawUi.tournamentAnnouncement, copy.locale)
      : null,
  };

  return (
    <div
      className="absolute inset-0 z-[20000] font-[var(--pl-font-game)] text-[var(--pl-color-ink)] [image-rendering:auto]"
      data-poke-lounge-world-ui="true"
    >
      <WorldNoticeLayer
        copy={copy}
        gameStateStore={gameStateStore}
        onPreviousResultClose={() => uiStore.dispatch({ type: "close-previous-round-result" })}
        onResultLobby={onResultLobby}
        onResultNewGame={onResultNewGame}
        ui={ui}
      />
    </div>
  );
}

export function WorldNoticeLayer({
  copy,
  gameStateStore,
  onResultLobby,
  onResultNewGame,
  onPreviousResultClose,
  ui,
}: {
  copy: PokeLoungeCopy;
  gameStateStore: GameStateStore;
  onResultLobby(): void;
  onResultNewGame(): void;
  onPreviousResultClose(): void;
  ui: WorldUiSnapshot;
}) {
  const gameState = useSyncExternalStore(
    gameStateStore.subscribe,
    gameStateStore.getState,
    gameStateStore.getState,
  );
  const tournamentProjection = gameState.tournament.serverProjection;

  return (
    <div className="pointer-events-none absolute inset-0" aria-live="polite">
      {/* Keep concurrent notices in one bounded flow, including the interaction hint. */}
      <div className="pointer-events-auto absolute top-2 left-1/2 flex max-h-[calc(100%-16px)] w-[calc(100%-16px)] max-w-sm -translate-x-1/2 flex-col items-center gap-2 overflow-y-auto overscroll-contain break-keep [overflow-wrap:anywhere] [&>div]:shrink-0">
        {ui.areaAnnouncement ? (
          <div className="justify-self-center rounded-[7px] border-[3px] border-[#304550] bg-[#fffdf0] px-3 py-2 text-center text-sm leading-[1.25] font-black whitespace-pre-line text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#a8bcb1]">
            {ui.areaAnnouncement}
          </div>
        ) : null}
        {ui.fieldMessage ? (
          <div
            role="status"
            className="justify-self-center rounded-[7px] border-[3px] border-[#304550] bg-[#fffdf0] px-3 py-2 text-center text-sm leading-[1.25] font-black whitespace-pre-line text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#a8bcb1]"
          >
            {ui.fieldMessage}
          </div>
        ) : null}
        {ui.nurseMessage ? (
          <div className="justify-self-center rounded-[7px] border-[3px] border-[#304550] bg-[#fffdf0] px-3 py-2 text-center text-sm leading-[1.25] font-black whitespace-pre-line text-[#304550] shadow-[inset_0_0_0_2px_#fffdf0,inset_0_0_0_4px_#a8bcb1]">
            {ui.nurseMessage}
          </div>
        ) : null}
        {/* The prompt would sit on the line being read while the trainer is busy. */}
        {ui.interactionPrompt && !ui.fieldMessage ? (
          <div className="max-w-full rounded-[7px] border-2 border-[#304550] bg-[#fffdf0] px-2 py-1 text-center text-xs leading-[1.25] font-bold whitespace-pre-line text-[#304550]">
            {ui.interactionPrompt}
          </div>
        ) : null}
      </div>
      {ui.nurseHealing.active ? <NurseHealingEffect key={ui.nurseHealing.effectCount} /> : null}
      {ui.tournamentAnnouncement && tournamentProjection ? (
        <TournamentBracketPanel
          copy={copy}
          projection={tournamentProjection}
          text={ui.tournamentAnnouncement}
        />
      ) : ui.tournamentAnnouncement ? (
        <PixelPanel
          className="pointer-events-none absolute top-2 left-1/2 z-[900] box-border w-[min(calc(100%-16px),720px)] -translate-x-1/2 rounded-[9px] border-[3px] border-[#506d7b] bg-[#293d48] px-3 py-2.5 text-center text-sm leading-[1.45] font-black whitespace-pre-line text-[var(--pl-color-surface-raised)] shadow-[inset_0_0_0_2px_#b0c1b3,0_4px_0_#20333c]"
          data-poke-lounge-tournament-announcement="true"
        >
          {ui.tournamentAnnouncement}
        </PixelPanel>
      ) : null}
      {ui.tournamentResult ? (
        <TournamentResultPanel
          copy={copy}
          locale={copy.locale}
          panel={ui.tournamentResult}
          onLobby={onResultLobby}
          onNewGame={onResultNewGame}
        />
      ) : ui.previousRoundResult ? (
        <TournamentResultPanel
          copy={copy}
          locale={copy.locale}
          panel={ui.previousRoundResult}
          onLobby={onResultLobby}
          onNewGame={onResultNewGame}
          onClose={onPreviousResultClose}
          startNotice={<RoundStartNotice copy={copy} state={gameState} />}
        />
      ) : null}
    </div>
  );
}

// Sparkles rise around the trainer: [left, bottom, colour, delay ms].
const NURSE_SPARKLES: readonly (readonly [string, string, string, number])[] = [
  ["30%", "38%", "#fff176", 0],
  ["70%", "40%", "#81d4fa", 80],
  ["42%", "30%", "#f8bbd0", 160],
  ["58%", "32%", "#c5e1a5", 240],
  ["24%", "46%", "#ffffff", 360],
  ["76%", "48%", "#fff176", 440],
  ["36%", "52%", "#81d4fa", 560],
  ["64%", "54%", "#f8bbd0", 640],
  ["50%", "36%", "#ffffff", 720],
  ["46%", "50%", "#c5e1a5", 820],
];

/** The party is healed: the field glows twice, rings spread from the trainer and sparkles rise. */
export function NurseHealingEffect() {
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      data-poke-lounge-nurse-effect="true"
      aria-hidden="true"
    >
      <div className="absolute inset-0 animate-[world-nurse-flash_1200ms_ease-in-out_forwards] bg-[radial-gradient(circle_at_50%_50%,#f4ffe8_0%,#c9f2b0_45%,#8fd6a0_100%)] mix-blend-screen motion-reduce:animate-none motion-reduce:opacity-30" />
      {[0, 380].map(delay => (
        <div
          key={delay}
          className="absolute top-1/2 left-1/2 size-56 -translate-x-1/2 -translate-y-1/2 animate-[world-nurse-ring_900ms_ease-out_both] rounded-full border-[6px] border-[#f4ffe8] opacity-0 shadow-[0_0_24px_#a5e88a,inset_0_0_24px_#a5e88a] motion-reduce:hidden"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
      {NURSE_SPARKLES.map(([left, bottom, color, delay]) => (
        <i
          key={`${left}${bottom}`}
          className="absolute size-3 rotate-45 animate-[world-nurse-sparkle_900ms_ease-out_both] opacity-0 shadow-[0_0_8px_white] motion-reduce:hidden"
          style={{ left, bottom, background: color, animationDelay: `${delay}ms` }}
        />
      ))}
    </div>
  );
}
