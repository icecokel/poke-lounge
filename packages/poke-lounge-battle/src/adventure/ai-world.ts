import { normalizeGen4Traits } from "../gen4/traits";
import { restoreGen4FieldPokemon } from "../gen4/adventure";
import { AI_DIFFICULTY_PROFILES, DEFAULT_AI_DIFFICULTY, type AiDifficulty } from "../ai-difficulty";
import { getBattleMessageDisplayMs, isHiddenAfterTurn } from "../battle-presentation";
import { estimateAiMoveDamage, hasClassicStarterPlaceholder, randomItem } from "../ai-policy";
import { normalizeCompetitiveParty, type NormalizedCompetitiveParty } from "../competitive-party";
import {
  chooseBattleBagItem,
  chooseBattleCommand,
  choosePartySlot,
  choosePlayerMove,
  isBattleMoveSelectable,
  materializeResolvedWildBattleReward,
  popBattleMessage,
} from "./battle/battle-logic";
import {
  createStoredBattlePokemon,
  createWildBattleState,
  type RomPersonalRecordCollection,
  type RomRefinedMoveCollection,
} from "./battle/wild-battle-factory";
import { createPlayerPokemonMoveFromRom, MAX_POKEMON_MOVE_COUNT } from "./battle/level-up-moves";
import { planBattlePartyProgression } from "./battle/level-up-progression";
import { getEvolutionTable } from "./battle/evolution-table";
import { getRuntimePokemonSpeciesSummary } from "./data/game-data-json";
import type { BattlePokemon, BattleScreenState } from "./battle/battle-types";
import { findBattleReadyPartySlot } from "./player/battle-ready-party";
import { healPokemon } from "./player/heal-pokemon";
import {
  PLAYER_PARTY_SLOT_COUNT,
  type PlayerFacing,
  type PlayerPokemonSlot,
} from "./player/player-types";
import {
  FIELD_MAP,
  NURSE_HEAL_DURATION_MS,
  NURSE_INTERACTION_DISTANCE,
  PLAYER_FEET_OFFSET,
  playerFeet,
  resolveFieldEncounterAreaId,
} from "./world/field-map";
import { LOCAL_PLAYER_SPEED, AI_REMOTE_PLAYER_INTERPOLATION_MS } from "./world/player-motion";
import {
  moveWorldPlayer,
  worldPlayerCollides,
  type WorldPosition,
} from "./world/world-runtime-motion";
import type { WorldMapModel } from "./world/world-map-model";
import { consumeCompletedTileSteps, createTileStepTracker, pixelToTile } from "./world/tile-steps";
import { createWildEncounterLevelRange, rollWildEncounter } from "./world/wild-encounters";
import { selectWildEncounterConfig } from "./world/wild-encounter-tables";

export interface AiAdventureState {
  position: WorldPosition;
  facing: PlayerFacing;
  updatedAtMs: number;
  roundIndex: number;
  activity: "idle" | "moving" | "hunting" | "recovering" | "tournament";
  path: WorldPosition[];
  party: PlayerPokemonSlot<BattlePokemon>[];
  activeSlotIndex: number;
  inventory: Record<string, number>;
  box: BattlePokemon[];
  battle: BattleScreenState | null;
  readyAtMs: number;
}

export interface AiAdventureContext {
  sharePartyExperience?: boolean;
  partyExperienceRatio?: 0 | 0.75 | 0.8 | 1;
  experienceMultiplier?: 1 | 1.25 | 2 | 2.5;
  model: WorldMapModel;
  pokemonData: RomPersonalRecordCollection;
  moveData: RomRefinedMoveCollection;
  encounterData: unknown;
}

export function createAiAdventure(
  party: NormalizedCompetitiveParty,
  nowMs: number,
  context: AiAdventureContext,
): AiAdventureState {
  const useStarterMoves = hasClassicStarterPlaceholder(party);
  return {
    position: { ...FIELD_MAP.fallbackSpawn },
    facing: "front",
    updatedAtMs: nowMs,
    roundIndex: 0,
    activity: "idle",
    path: [],
    activeSlotIndex: party.activeSlotIndex,
    inventory: {},
    box: [],
    battle: null,
    readyAtMs: nowMs,
    party: party.members.map(member => ({
      slotIndex: member.slotIndex,
      pokemon: createStoredBattlePokemon({
        personalRecords: context.pokemonData,
        moveRecords: context.moveData,
        pokemon: {
          ...member,
          name: getRuntimePokemonSpeciesSummary(member.speciesId)!.name,
          moves: useStarterMoves
            ? undefined
            : member.moves.map(({ moveId, pp }) => ({
                ...createPlayerPokemonMoveFromRom(moveId, context.moveData),
                pp,
              })),
        },
      }),
    })),
  };
}

export function advanceAiAdventure(
  state: AiAdventureState,
  nowMs: number,
  roundIndex: number,
  preparing: boolean,
  context: AiAdventureContext,
  random: () => number = Math.random,
  difficulty: AiDifficulty = DEFAULT_AI_DIFFICULTY,
): void {
  const profile = AI_DIFFICULTY_PROFILES[difficulty];
  const elapsedMs = Math.min(
    AI_REMOTE_PLAYER_INTERPOLATION_MS,
    Math.max(0, nowMs - state.updatedAtMs),
  );
  state.updatedAtMs = Math.max(state.updatedAtMs, nowMs);
  if (state.roundIndex !== roundIndex) {
    state.roundIndex = roundIndex;
    state.battle = null;
    state.path = [];
  }
  if (!preparing) {
    // Always strip temporary moves at the cutoff, but only award a decided battle.
    if (state.battle) settleAiWildBattle(state, state.battle, context);
    // Human parties heal on COMPETITIVE_ASSIGNMENT, and PvP damage stays isolated.
    if (roundIndex > 0 && state.activity !== "tournament") {
      state.party = state.party.map(slot => ({
        ...slot,
        pokemon: slot.pokemon ? healPokemon(slot.pokemon) : null,
      }));
    }
    state.activity = roundIndex > 0 ? "tournament" : "idle";
    state.battle = null;
    return;
  }
  if (state.battle) {
    state.activity = "hunting";
    if (nowMs >= state.readyAtMs) advanceWildBattle(state, nowMs, context, random, difficulty);
    return;
  }
  if (nowMs < state.readyAtMs) {
    state.activity = "recovering";
    return;
  }
  const needsHeal = state.party.some(
    ({ pokemon }) =>
      pokemon &&
      (pokemon.currentHp < pokemon.maxHp * 0.6 ||
        pokemon.status !== "normal" ||
        pokemon.moves.every(move => move.pp === 0)),
  );
  const nurse = context.model.npcs.find(npc => npc.name === "nurse");
  if (!nurse) throw new Error("AI world nurse is missing");
  if (
    needsHeal &&
    Math.hypot(state.position.x - nurse.x, state.position.y - nurse.y) <= NURSE_INTERACTION_DISTANCE
  ) {
    state.party = state.party.map(slot => ({
      ...slot,
      pokemon: slot.pokemon ? healPokemon(slot.pokemon) : null,
    }));
    state.activeSlotIndex = state.party.find(slot => slot.pokemon)!.slotIndex;
    state.path = [];
    state.readyAtMs = nowMs + NURSE_HEAL_DURATION_MS;
    state.activity = "recovering";
    return;
  }
  if (!state.path.length || (needsHeal && state.activity !== "recovering")) {
    const grass = getWalkableTallGrass(context.model);
    if (grass.length === 0) throw new Error("AI world has no tall grass");
    const huntingTarget = grass[Math.min(grass.length - 1, Math.floor(random() * grass.length))]!;
    const target = needsHeal ? FIELD_MAP.recoverySpawn : huntingTarget;
    state.path = findAiPath(state.position, target, context.model);
  }
  state.activity = needsHeal ? "recovering" : "moving";
  let distance = (LOCAL_PLAYER_SPEED * elapsedMs) / 1000;
  const tracker = createTileStepTracker(playerFeet(state.position), context.model.tileWidth);
  while (distance > 0 && state.path.length) {
    const target = state.path[0];
    const dx = target.x - state.position.x,
      dy = target.y - state.position.y;
    const length = Math.hypot(dx, dy);
    if (length < 0.01) {
      state.path.shift();
      continue;
    }
    const step = Math.min(distance, length, 4);
    const next = moveWorldPlayer(
      state.position,
      { x: (dx / length) * LOCAL_PLAYER_SPEED, y: (dy / length) * LOCAL_PLAYER_SPEED },
      (step / LOCAL_PLAYER_SPEED) * 1000,
      context.model,
    );
    if (next.x === state.position.x && next.y === state.position.y) {
      state.path = [];
      break;
    }
    state.facing =
      Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "front" : "back";
    state.position = next;
    distance -= step;
    for (const completedStep of consumeCompletedTileSteps(tracker, playerFeet(next))) {
      if (
        !context.model.tallGrassCoordinates.has(`${completedStep.to.x},${completedStep.to.y}`) ||
        !state.party.some(slot => slot.pokemon && slot.pokemon.currentHp > 0)
      )
        continue;
      const config = selectWildEncounterConfig(
        context.encounterData,
        FIELD_MAP.key,
        resolveFieldEncounterAreaId({
          x: (completedStep.to.x + 0.5) * context.model.tileWidth,
          y: (completedStep.to.y + 0.5) * context.model.tileHeight,
        }),
        context.pokemonData,
      );
      if (!config) throw new Error("AI encounter table is missing");
      const occupied = state.party.flatMap(slot => (slot.pokemon ? [slot.pokemon] : []));
      const encounter = rollWildEncounter({
        method: "grass",
        mapKey: FIELD_MAP.key,
        step: completedStep,
        random,
        rate: config.encounterRate,
        slots: config.slots,
        levelRange: createWildEncounterLevelRange(
          Math.round(occupied.reduce((sum, p) => sum + p.level, 0) / occupied.length),
        ),
      });
      if (!encounter) continue;
      state.battle = createWildBattleState({
        random,
        encounter,
        sharePartyExperience: context.sharePartyExperience,
        partyExperienceRatio: context.partyExperienceRatio,
        experienceMultiplier: context.experienceMultiplier,
        personalRecords: context.pokemonData,
        moveRecords: context.moveData,
        playerParty: state.party,
        activePartySlotIndex: state.activeSlotIndex,
      });
      state.path = [];
      state.activity = "hunting";
      state.readyAtMs =
        nowMs + 640 + getMessageQueueDisplayMs(state.battle) + profile.wildActionDelayMs;
      return;
    }
  }
}

/**
 * The time a player would need to see the queued messages; an empty queue counts as one.
 * The AI hunts at the player's pace on purpose, or it would outgrow them; the owner decided this
 * together with the message times (GAME_POLICY.md, section 3). Animations were never counted.
 */
function getMessageQueueDisplayMs(battle: BattleScreenState): number {
  const messages = battle.messageQueue.length > 0 ? battle.messageQueue : [""];
  return messages.reduce(
    (sum, message, index) =>
      sum + getBattleMessageDisplayMs(message, battle.messageHpSnapshots?.[index]?.animation),
    0,
  );
}

function settleAiWildBattle(
  state: AiAdventureState,
  encounter: BattleScreenState,
  context: AiAdventureContext,
): void {
  const battle = materializeResolvedWildBattleReward(encounter);
  // Strip temporary moves before planning growth so new moves never pass through restoration.
  let fieldPlayer = battle.player;
  if (battle.mechanicsVersion === 3 && battle.gen4Session) {
    const party = battle.player.party.map(slot => ({
      ...slot,
      pokemon: slot.pokemon ? restoreGen4FieldPokemon(battle, 0, slot.slotIndex) : null,
    }));
    const active = party.find(slot => slot.slotIndex === battle.player.activePartySlotIndex);
    fieldPlayer = { ...battle.player, party, pokemon: active?.pokemon ?? battle.player.pokemon };
  }
  const plan = planBattlePartyProgression({
    state: { ...battle, player: fieldPlayer },
    previousParty: state.party,
    personalRecords: context.pokemonData,
    moveRecords: context.moveData,
    evolutionTable: getEvolutionTable(context.pokemonData),
  });
  const player = plan?.player ?? fieldPlayer;
  state.party = player.party.map(slot => {
    if (!slot.pokemon) return slot;
    const change = plan?.changes.find(entry => entry.slotIndex === slot.slotIndex);
    if (!change?.pendingMoveLearnings.length) return slot;
    const pokemon = slot.pokemon;
    // AI keeps the most recent four moves while the human gets a replacement prompt.
    const moves = [
      ...pokemon.moves,
      ...change.pendingMoveLearnings.map(item => item.newMove),
    ].slice(-MAX_POKEMON_MOVE_COUNT);
    return { ...slot, pokemon: { ...pokemon, moves } };
  });
  const caught = battle.result?.capturedPokemon;
  if (caught && battle.result?.winnerPlayerId === battle.player.playerId) {
    const slotIndex = Array.from({ length: PLAYER_PARTY_SLOT_COUNT }, (_, i) => i).find(
      i => !state.party.some(slot => slot.slotIndex === i && slot.pokemon),
    );
    if (slotIndex === undefined) state.box.push(caught);
    else
      state.party = [
        ...state.party.filter(slot => slot.slotIndex !== slotIndex),
        { slotIndex, pokemon: caught },
      ];
  }
  state.battle = null;
  if (state.party.every(slot => !slot.pokemon || slot.pokemon.currentHp <= 0)) {
    // The player's defeated party also returns to the nurse before healing.
    state.position = { ...FIELD_MAP.recoverySpawn };
    state.path = [];
    state.activity = "recovering";
  }
}

function advanceWildBattle(
  state: AiAdventureState,
  nowMs: number,
  context: AiAdventureContext,
  random: () => number,
  difficulty: AiDifficulty,
): void {
  const profile = AI_DIFFICULTY_PROFILES[difficulty];
  let battle = state.battle!;
  if (battle.result) {
    settleAiWildBattle(state, battle, context);
    return;
  }
  // An empty intro or resolving queue still needs the transition to command on resume.
  do {
    battle = popBattleMessage(battle);
  } while (battle.messageQueue.length);
  state.party = battle.player.party;
  const partyFull = state.party.filter(slot => slot.pokemon).length >= PLAYER_PARTY_SLOT_COUNT;
  if (battle.phase === "party-select") {
    // After Baton Pass / U-turn the active Pokémon is still alive but is not a legal target.
    const living = battle.player.party.filter(
      slot => slot.pokemon && slot.pokemon.currentHp > 0 && slot.pokemon.status !== "fainted",
    );
    const switchSlots = battle.gen4Requests?.[0].switchSlots;
    const replacement =
      (switchSlots
        ? living.find(slot => switchSlots.includes(slot.slotIndex))
        : living.find(slot => slot.slotIndex !== battle.player.activePartySlotIndex)) ?? living[0];
    if (replacement) battle = choosePartySlot(battle, replacement.slotIndex, random);
  } else if (battle.phase === "command") {
    const capture =
      !partyFull &&
      battle.opponent.pokemon.currentHp <= battle.opponent.pokemon.maxHp * 0.5 &&
      !isHiddenAfterTurn(battle.gen4Requests?.[1], false);
    // A forced continuation or Struggle already consumes the turn. Only a rejected
    // bag command that left the same turn open may fall back to Fight.
    const before = battle;
    battle = chooseBattleCommand(before, capture ? "bag" : "fight", { random });
    if (capture && battle.phase === "command" && battle.gen4Session === before.gen4Session)
      battle = chooseBattleCommand(before, "fight", { random });
  }
  if (battle.phase === "bag-select") {
    battle = chooseBattleBagItem(battle, "pokeball", {
      random,
      captureRandom16: () => Math.floor(random() * 65536),
      captureRateMultiplier: profile.captureRateMultiplier,
    });
  } else if (battle.phase === "move-select") {
    const moves = battle.player.pokemon.moves;
    const candidates = moves
      .map((move, index) => ({ move, index }))
      .filter(({ move }) => isBattleMoveSelectable(move, battle.gen4Requests?.[0]));
    // A full party trains by finishing wild battles quickly instead of collecting more Pokemon.
    const move =
      profile.wildMoveSelection === "random" && !partyFull
        ? randomItem(candidates, random)
        : candidates.sort(
            (a, b) =>
              estimateAiMoveDamage(battle.player.pokemon, battle.opponent.pokemon, b.move.id) -
                estimateAiMoveDamage(battle.player.pokemon, battle.opponent.pokemon, a.move.id) ||
              a.index - b.index,
          )[0];
    battle = choosePlayerMove(battle, move?.index ?? 0, { random });
  }
  state.battle = battle;
  state.readyAtMs = nowMs + getMessageQueueDisplayMs(battle) + profile.wildActionDelayMs;
}

const walkableTallGrassByModel = new WeakMap<WorldMapModel, readonly WorldPosition[]>();

/** AI paths use tile centers. Pick a walkable center whose feet land in the desired grass tile. */
function getWalkableTallGrass(model: WorldMapModel): readonly WorldPosition[] {
  let targets = walkableTallGrassByModel.get(model);
  if (!targets) {
    const { tileWidth, tileHeight } = model;
    const feetRows = Math.floor((tileHeight / 2 + PLAYER_FEET_OFFSET) / tileHeight);
    targets = [...model.tallGrassCoordinates].flatMap(coordinate => {
      const [x, y] = coordinate.split(",").map(Number);
      const target = { x: (x + 0.5) * tileWidth, y: (y - feetRows + 0.5) * tileHeight };
      return worldPlayerCollides(target, model) ? [] : [target];
    });
    walkableTallGrassByModel.set(model, targets);
  }
  return targets;
}

export function aiCompetitiveParty(state: AiAdventureState): NormalizedCompetitiveParty | null {
  const party = state.battle?.player.party ?? state.party;
  const battleSlotIndex = state.battle?.player.activePartySlotIndex;
  // Like human party submissions, wait for forced switching / nurse recovery to finish.
  // The private adventure must keep advancing even when no legal tournament party exists yet.
  // Outside a battle no switch can be pending, so there is no slot to check here.
  if (party.find(slot => slot.slotIndex === battleSlotIndex)?.pokemon?.currentHp === 0) return null;
  // Battles keep the lead, which may have fainted. Unlike the check for human parties, the one
  // below rejects a fainted lead, so submit the first able Pokémon until the nurse heals the party.
  const activeSlotIndex = findBattleReadyPartySlot(party, state.activeSlotIndex)?.slotIndex;
  if (activeSlotIndex === undefined) return null;
  return normalizeCompetitiveParty({
    version: 2,
    activeSlotIndex,
    members: party.flatMap(slot =>
      slot.pokemon
        ? [
            {
              slotIndex: slot.slotIndex,
              speciesId: slot.pokemon.speciesId,
              level: slot.pokemon.level,
              experience: slot.pokemon.experience,
              currentHp: slot.pokemon.currentHp,
              status: slot.pokemon.status,
              ...normalizeGen4Traits(slot.pokemon.speciesId, slot.pokemon),
              individualValues: slot.pokemon.individualValues,
              moves: slot.pokemon.moves.map(move => ({ moveId: move.id, pp: move.pp })),
            },
          ]
        : [],
    ),
  });
}

export function findAiPath(
  from: WorldPosition,
  target: WorldPosition,
  model: WorldMapModel,
): WorldPosition[] {
  const start = pixelToTile(from, model.tileWidth),
    end = pixelToTile(target, model.tileWidth);
  const key = (p: WorldPosition) => `${p.x},${p.y}`;
  const center = (p: WorldPosition) => ({
    x: (p.x + 0.5) * model.tileWidth,
    y: (p.y + 0.5) * model.tileHeight,
  });
  const queue = [start],
    previous = new Map<string, WorldPosition | null>([[key(start), null]]);
  for (let i = 0; i < queue.length; i++) {
    const point = queue[i];
    if (key(point) === key(end)) {
      const path: WorldPosition[] = [];
      for (
        let current: WorldPosition | null = point;
        current;
        current = previous.get(key(current)) ?? null
      )
        path.unshift(center(current));
      return path;
    }
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]) {
      const next = { x: point.x + dx, y: point.y + dy };
      if (previous.has(key(next)) || worldPlayerCollides(center(next), model)) continue;
      previous.set(key(next), point);
      queue.push(next);
    }
  }
  return [];
}
