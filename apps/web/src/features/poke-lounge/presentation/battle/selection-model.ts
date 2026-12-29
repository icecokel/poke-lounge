import type { MobileBattleUiAction, MobileBattleUiState } from "../../contracts/battle-controls";
export type BattleCandidate = {
  context: string;
  identity: string;
  index: number;
};
export function selectionContext(state: MobileBattleUiState): string {
  return state.selectionKey ?? state.phase;
}
export function pokemonIdentity(pokemon: MobileBattleUiState["party"][number]): string {
  return `${pokemon.slotIndex}:${pokemon.name}:${pokemon.level}:${pokemon.sprite?.path ?? ""}:${pokemon.sprite?.frame ?? ""}`;
}
export function canChooseBattleAction(state: MobileBattleUiState, now = Date.now()): boolean {
  return (
    !state.isInputLocked &&
    !state.spectating &&
    !state.isHelpOpen &&
    (state.canSubmitAction ?? !state.message) &&
    (state.turnEndsAtMs == null || state.turnEndsAtMs > now) &&
    ["command", "move-select", "party-select"].includes(state.phase)
  );
}

// Revalidate against the *latest* snapshot at confirmation time. Filtered list
// positions must never be confused with runtime party slots.
export function candidateAction(
  candidate: BattleCandidate | null,
  state: MobileBattleUiState,
  now = Date.now(),
): MobileBattleUiAction | null {
  if (
    !candidate ||
    candidate.context !== selectionContext(state) ||
    !canChooseBattleAction(state, now) ||
    state.phase !== "party-select"
  )
    return null;
  const pokemon = state.party.find(p => p.slotIndex === candidate.index);
  return pokemon &&
    !pokemon.isEmpty &&
    !pokemon.isFainted &&
    !pokemon.isCurrent &&
    pokemon.currentHp > 0 &&
    pokemon.canSwitch &&
    pokemonIdentity(pokemon) === candidate.identity
    ? { type: "select-party", index: pokemon.slotIndex }
    : null;
}

/** HeartGold colours a 48-pixel bar: yellow above 20%, green above half. Every HP bar uses this. */
export function healthTone(ratio: number): "danger" | "warning" | "healthy" {
  const hpPixels = Math.floor(ratio * 48);
  return hpPixels < 10 ? "danger" : hpPixels <= 24 ? "warning" : "healthy";
}

export function pokemonHealth(current: number | null, max: number | null) {
  if (
    current == null ||
    max == null ||
    !Number.isFinite(current) ||
    !Number.isFinite(max) ||
    max <= 0 ||
    current < 0 ||
    current > max
  )
    return null;
  const ratio = current / max;
  return {
    current: Math.floor(current),
    max: Math.floor(max),
    ratio,
    level: healthTone(ratio),
  };
}

/** Commands a server battle never offers, unless the battle answers "run" with a refusal. */
export function isUnavailableInServerBattle(
  state: MobileBattleUiState,
  command: MobileBattleUiState["commands"][number]["id"],
): boolean {
  return Boolean(
    state.isAuthoritative && (command === "bag" || (command === "run" && !state.refusesRun)),
  );
}

export function canChooseBattleCommand(
  state: MobileBattleUiState,
  command: MobileBattleUiState["commands"][number]["id"],
  now = Date.now(),
): boolean {
  return (
    state.phase === "command" &&
    canChooseBattleAction(state, now) &&
    !isUnavailableInServerBattle(state, command) &&
    (command !== "bag" || state.canCapture !== false)
  );
}
