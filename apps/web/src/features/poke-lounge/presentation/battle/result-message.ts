import { BATTLE_END_CONFIRM_MESSAGE } from "@poke-lounge/battle/adventure/battle/battle-logic";
import type { BattleScreenState } from "@poke-lounge/battle/adventure/battle/battle-types";
import { withTopicParticle } from "@poke-lounge/battle/battle-message-text";

/** Names the player who left. Leaving and staying disconnected both reach us as a forfeit. */
export function formatForfeitMessage(playerName: string): string {
  return `${withTopicParticle(playerName)} 승부를 포기했다!`;
}

/** A saved capture is already in the PC Box; until the result is saved it only will be. */
export type CaptureDestination = "party" | "box" | "box-on-confirm";

const CONFIRM = "확인을 누르면 필드로 돌아갑니다.";
const OUTCOME_SUMMARY = {
  won: "승리했습니다.",
  lost: "패배했습니다.",
  draw: "비겼습니다.",
} as const;

/** How every battle that returns to the field closes. Translated line by line. */
export function formatBattleOutcomeMessage(outcome: keyof typeof OUTCOME_SUMMARY): string {
  return [OUTCOME_SUMMARY[outcome], CONFIRM].join("\n");
}

/** Replace only the displayed sentinel, never the queue used by input/animation policy. */
export function formatBattleResultMessage(
  state: Pick<BattleScreenState, "messageQueue" | "result" | "player">,
  captureDestination: CaptureDestination,
): string | null {
  const message = state.messageQueue[0] ?? null;
  if (message !== BATTLE_END_CONFIRM_MESSAGE || !state.result) return message;
  const result = state.result;
  const won = result.winnerPlayerId === state.player.playerId;
  if (won && result.reason === "capture" && result.capturedPokemon) {
    const { name } = result.capturedPokemon;
    // Translated line by line; the PC Box line by its matching sentence in RUNTIME_TEXT_PATTERNS.
    if (captureDestination === "box")
      return [
        `포획 성공: ${name}`,
        `${withTopicParticle(name)} PC 박스로 전송되었다!`,
        CONFIRM,
      ].join("\n");
    return [
      `포획 성공: ${name}`,
      captureDestination === "party"
        ? "확인하면 포켓몬이 파티에 합류하고 필드로 돌아갑니다."
        : "파티가 가득 찼습니다. 확인하면 포켓몬을 PC 박스로 보내고 필드로 돌아갑니다.",
    ].join("\n");
  }
  // The run command has just shown "무사히 도망쳤다!"; only an escape by a move names its side.
  if (result.reason === "run" && !result.escapedSide) return CONFIRM;
  if (result.reason === "run")
    return [
      result.escapedSide === "opponent" ? "야생 포켓몬이 도망쳤다!" : "무사히 도망쳤다!",
      CONFIRM,
    ].join("\n");
  return formatBattleOutcomeMessage(won ? "won" : "lost");
}
