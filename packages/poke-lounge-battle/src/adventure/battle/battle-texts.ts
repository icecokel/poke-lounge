import {
  withConjunctionParticle,
  withObjectParticle,
  withTopicParticle,
} from "../../battle-message-text";

// Korean source sentences; the web localization module translates them. They are not in
// battle-message-text.ts because the league engine fingerprint locks that file.
export const RUN_FAILURE_MESSAGE = "도망칠 수 없다!";
export const TRAINER_BATTLE_RUN_MESSAGE = "안돼! 승부 도중에 상대에게 등을 보일 순 없어!";
export const TRAINER_BATTLE_BALL_MESSAGES = [
  "트레이너가 볼을 튕겨내 버렸다!",
  "남의 것에 손대면 도둑!",
] as const;
/** The original's words for a ball aimed at a Pokémon that is underground, in the air or the like. */
export const HIDDEN_TARGET_BALL_MESSAGE = "안돼! 포켓몬이 보이지 않아서 목표를 정할 수가 없어...!";
export const NO_PP_MESSAGE = "남은 기술 포인트가 없다!";
export const SWITCH_FAILURE_MESSAGE = "교체할 수 없다!";
export const ACTION_FAILURE_MESSAGE = "지금은 그 행동을 할 수 없다.";

/** Indexed by how many times the ball shook before the Pokémon broke free. */
export const CAPTURE_FAILURE_MESSAGES = [
  "안돼! 포켓몬이 볼에서 나와버렸다!",
  "아아! 잡았다고 생각했는데!",
  "아쉽다! 조금만 더하면 잡을 수 있었는데!",
  "아깝다! 조금만 더하면 됐는데!",
] as const;

export function getCaptureFailureMessage(shakes: number): string {
  return CAPTURE_FAILURE_MESSAGES[shakes] ?? CAPTURE_FAILURE_MESSAGES[0];
}

export function formatBallThrownMessage(trainerName: string, ballName: string): string {
  return `${withTopicParticle(trainerName)} ${withObjectParticle(ballName)} 썼다!`;
}

export function formatCaptureSuccessMessage(pokemonName: string): string {
  return `신난다-! ${withObjectParticle(pokemonName)} 붙잡았다!`;
}

export function formatTrainerVictoryMessage(trainerName: string): string {
  return `${withConjunctionParticle(trainerName)}의 승부에서 이겼다!`;
}

export function formatTrainerDefeatMessage(trainerName: string): string {
  return `${withConjunctionParticle(trainerName)}의 승부에서 졌다!`;
}

export function formatTrainerDrawMessage(trainerName: string): string {
  return `${withConjunctionParticle(trainerName)}의 승부에서 비겼다!`;
}

const NO_USABLE_POKEMON_ENDING = "싸울 수 있는 포켓몬이 없다!";
const BLACKOUT_MESSAGE_ENDING = "눈앞이 하얘졌다!";
export const BLACKOUT_MESSAGE_ENDINGS = [NO_USABLE_POKEMON_ENDING, BLACKOUT_MESSAGE_ENDING];

/** What the original says once the player's last Pokémon has fainted, in a loss or a draw. */
export function createBlackoutMessages(playerName: string): string[] {
  return [
    `${playerName}에게는 ${NO_USABLE_POKEMON_ENDING}`,
    `${withTopicParticle(playerName)} ${BLACKOUT_MESSAGE_ENDING}`,
  ];
}

/**
 * The screen turns white before this message. Battles hold the Korean sentence in every language
 * and translate it only for display.
 */
export function isBlackoutMessage(message: string | undefined): boolean {
  return message?.endsWith(BLACKOUT_MESSAGE_ENDING) ?? false;
}
