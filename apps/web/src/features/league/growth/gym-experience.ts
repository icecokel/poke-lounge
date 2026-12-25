import {
  getRuntimePokemonData,
  getRuntimePokemonMoveDetails,
} from "@poke-lounge/battle/adventure/data/game-data-json";
import { canAttackHurtUser, isBattleFaintMessage } from "@poke-lounge/battle/battle-presentation";
import { leagueTrainerExperience } from "@poke-lounge/battle/league/growth/experience";
import {
  applyPlayerInput,
  startLeagueMatch,
  type LeagueMatchProgress,
} from "@poke-lounge/battle/league/match";

// A step tells faints and the cause of damage only in its sentence. Reading that is safe: the league
// engine fingerprint locks gen4/engine.ts, which writes it, and CI fails when it changes
// (`pnpm check:engine-version-lock`).

/**
 * The original gives experience when the action that caused the faint is over, but the match tells
 * the opponent's faint before the recoil or Destiny Bond that takes the player's Pokémon with it.
 * Perish Song ends both at once, too. Other damage at the end of the turn comes after the reward.
 * The player's league Pokémon hold no items, so there is no Life Orb. Explosion, Rough Skin and
 * Aftermath already hurt the user before the match tells the opponent's faint.
 */
function playerFaintsWithOpponent(steps: LeagueMatchProgress["steps"], faintIndex: number) {
  const later = steps.slice(faintIndex + 1);
  const fall = later.find(
    step => step.playerHp <= 0 || step.kind === "move" || step.event === "switch-in",
  );
  if (!fall || fall.kind === "move" || fall.event === "switch-in") return false;
  if (isBattleFaintMessage(fall.text))
    return fall === later[0] || (steps[faintIndex - 1]?.opponentHp ?? 0) > 0;
  const move = steps
    .slice(0, faintIndex)
    .reverse()
    .find(step => step.kind === "move");
  return (
    move?.actorSide === 0 &&
    move.opponentHp <= 0 &&
    canAttackHurtUser(getRuntimePokemonMoveDetails(move.moveId)?.effectCode ?? 0, move.hit) &&
    // The engine words recoil as unnamed extra damage. A Pokémon with Rock Head takes none, and
    // the first damage after the faint can then be a burn, poison or the weather.
    fall.text.endsWith(" 추가 데미지!") &&
    fall === later.find(step => step.kind === "status")
  );
}

/**
 * Experience for every opponent that fainted, whoever won. As in the original it goes to the
 * Pokémon that had faced that opponent and were still able to battle when it fainted.
 * Not a rule shared with the compute worker: only the browser grows a league party.
 */
export function gymExperienceBySlot(
  progress: LeagueMatchProgress,
  expMultiplierPermille: number,
): Map<number, number> {
  const raw = getRuntimePokemonData() as {
    species?: Record<string, { baseExpYield: number }>;
  } | null;
  const gainBySlot = new Map<number, number>();
  const facedBySlot = new Map<number, Set<number>>();
  const hpBySlot = new Map(
    progress.init.challenger.members.map(member => [member.slotIndex, member.currentHp]),
  );
  function face(opponentSlot: number, slot: number) {
    const faced = facedBySlot.get(opponentSlot);
    if (faced) faced.add(slot);
    else facedBySlot.set(opponentSlot, new Set([slot]));
  }
  function award(opponentSlot: number, fallenSlot: number | null) {
    const opponent = progress.frame.parties[1].members.find(m => m.slotIndex === opponentSlot);
    if (!opponent) return;
    const eligible = [...(facedBySlot.get(opponentSlot) ?? [])].filter(
      slot => slot !== fallenSlot && (hpBySlot.get(slot) ?? 0) > 0,
    );
    const gained = leagueTrainerExperience(
      raw?.species?.[opponent.speciesId]?.baseExpYield ?? 0,
      opponent.level,
      expMultiplierPermille,
      eligible.length,
    );
    for (const slot of eligible) gainBySlot.set(slot, (gainBySlot.get(slot) ?? 0) + gained);
  }
  function follow(match: LeagueMatchProgress) {
    for (const [index, step] of match.steps.entries()) {
      hpBySlot.set(step.playerSlotIndex, step.playerHp);
      face(step.opponentSlotIndex, step.playerSlotIndex);
      // The engine writes this sentence once per faint.
      if (step.actorSide === 1 && isBattleFaintMessage(step.text))
        award(
          step.opponentSlotIndex,
          playerFaintsWithOpponent(match.steps, index) ? step.playerSlotIndex : null,
        );
    }
    const [own, opponent] = match.frame.parties;
    face(opponent.activeSlotIndex, own.activeSlotIndex);
  }
  let replay = startLeagueMatch(progress.init);
  follow(replay);
  for (const input of progress.inputs) {
    replay = applyPlayerInput(replay, input);
    follow(replay);
  }
  return gainBySlot;
}
