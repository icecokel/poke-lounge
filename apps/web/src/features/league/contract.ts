import type { ComponentType } from "react";
import type { PokeLoungeRuntimeAssets } from "@/components/poke-lounge/runtime/game/assets/poke-lounge-runtime-assets";
import type {
  LeagueBattleParty,
  LeagueMatchMeasure,
  LeaguePartyClaim,
  LeagueSeed,
} from "@poke-lounge/battle/league/contract";
import type { LeagueMatchInit, LeagueMatchProgress } from "@poke-lounge/battle/league/match";
import type { LeagueGrowthView } from "@poke-lounge/battle/league/growth/contract";
import type { AccountProvider } from "@/components/poke-lounge/runtime/game/network/account-session";
import type { LocalPlayerState } from "@/features/poke-lounge/contracts/game-state";
import type { MoveLearningSummary } from "@/features/poke-lounge/contracts/move-learning";

export type LeagueLocale = "ko-KR" | "en-US" | "ja-JP";
export interface LeagueRuntime {
  locale: LeagueLocale;
  runtimeAssets: PokeLoungeRuntimeAssets;
  engineVersion: string;
} // 실행 데이터 등록은 load-runtime(F5a)이 끝낸 상태
export type SeasonPhase = "scheduled" | "open" | "closing" | "settled";
export interface SeasonView {
  id: number;
  displayName: Record<LeagueLocale, string>;
  openEnded: boolean;
  phase: SeasonPhase;
  startsAtMs: number;
  closesAtMs: number | null;
  settleDeadlineMs: number | null;
  starterSpeciesIds: number[];
  starterLevel: number;
}
export interface LeagueTestModeView {
  marker: string;
  starterLevel: number | null; // null = 테스트 대체 없음
  badgesRequired: number; // 0..8
  entryCooldownMinutes?: number;
  opponentLevelDrop: number; // 0..49
  accounts: number; // 1..8
  login: boolean; // Rust에 로그인 토큰이 있음
}
export interface StatusView {
  enabled: true;
  agentAccounts?: number;
  guestAllowed: boolean;
  isGuest: boolean;
  contractVersion: number;
  engineVersion: string | null;
  rulesVersion: number;
  nowMs: number;
  season: SeasonView | null;
  test?: LeagueTestModeView;
}
export interface RunView {
  id: string;
  status: "active" | "challenging" | "closed";
  starterSpeciesId: number;
  badges: number;
  createdAtMs: number;
}
export interface AttemptSummary {
  id: string;
  status: "active" | "completed" | "failed" | "expired" | "void";
  currentMatch: number;
  enteredAtMs: number;
  updatedAtMs: number;
  score: number | null;
  failReason: string | null;
}
export interface MeView {
  user: {
    displayName: string;
    isGuest: boolean;
    hasResumeCode: boolean;
    provider?: AccountProvider;
    nickname?: string | null;
    nicknameChangeableAtMs?: number | null;
  }; // F2 병합 전에는 nickname 없음
  season: SeasonView | null;
  run: RunView | null;
  attempt: AttemptSummary | null;
  nextEntryAtMs?: number | null;
  best: { score: number; acceptSeq?: string; bestRank: number | null; recordedAtMs: number } | null;
}

/** What the battle still shows once it is decided: growth, and how it ended. */
export interface LeagueBattleEnding {
  won: boolean;
  /** The party as the battle left it, with its growth. Without it the HP boxes stay as they are. */
  player?: Pick<LocalPlayerState, "displayName" | "party">;
  steps: LeagueBattleEndingStep[];
  onDone(): void;
}
export interface LeagueBattleEndingStep {
  text: string;
  /** Set on the closing message, which then tells the result. */
  outcome?: "won" | "lost" | "draw";
  learnedMove?: MoveLearningSummary;
  evolution?: { slotIndex: number; fromSpeciesId: number; toSpeciesId: number };
  /** Set on the message that reports it. `level` is missing on the experience message. */
  growth?: { slotIndex: number; level?: { value: number; maxHp: number } };
}

export interface LeagueJudgedBattleProps {
  mode: "badge" | "league";
  runtime: LeagueRuntime;
  init: Omit<LeagueMatchInit, "leadSlot">;
  /** `npcKey` selects the trainer portrait; registered players have none. */
  opponent: { displayName: string; className?: string; npcKey?: string };
  /** Growth save data for the badge battle HUD. */
  growthPlayer?: Pick<LocalPlayerState, "displayName" | "party">;
  matchLabel?: string;
  /** Names the player in a league match: on the HP box and when it is lost. A gym battle has
   *  `growthPlayer` and tells its loss in `ending`. */
  playerName?: string;
  ending?: LeagueBattleEnding;
  /** Gym battles only: the result could not be submitted, and the notice over the battle offers what
   *  to do next. A league match leaves this screen before it submits. */
  submitFailed?: boolean;
  onFinished(result: { progress: LeagueMatchProgress; leadSlot: number }): void;
  onAbort(): void;
}
export interface LeagueGrowthScreenProps {
  runtime: LeagueRuntime;
  status: StatusView;
  me: MeView;
  JudgedBattle: ComponentType<LeagueJudgedBattleProps>; // 셸(F5a)이 LeagueJudgedBattle을 넘긴다
  onRunStarted(run: RunView): void; // 스타터 확정으로 새 성장이 시작되면 셸의 me.run도 갱신
  onExit(reason: "home" | "run-changed"): void; // 홈으로. run-changed면 셸이 /me를 다시 읽음
  onEnterLeague(): void; // 리그 고원 문지기에게 "도전한다"를 고르면 입장 화면으로
}
export type LeagueEntryClaimResult =
  | {
      ok: true;
      claim: LeaguePartyClaim;
      preview: Array<{ slotIndex: number; speciesId: number; level: number; moveIds: number[] }>;
    }
  | {
      ok: false;
      reason: "NO_SAVE" | "PARTY_SIZE" | "PENDING_MINT" | "MINT_REJECTED" | "RUN_MISMATCH";
    };
export type { LeagueBattleParty, LeagueMatchMeasure, LeagueSeed, LeagueGrowthView };
