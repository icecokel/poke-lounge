import { healPokemon } from "@poke-lounge/battle/adventure/player/heal-pokemon";
import { PLAYER_PARTY_SLOT_COUNT } from "@poke-lounge/battle/adventure/player/player-types";
import {
  findBattleReadyPartySlot,
  isPartyPokemonBattleReady,
} from "@poke-lounge/battle/adventure/player/battle-ready-party";
import type {
  AddPokemonToPartyResult,
  DeferredMoveLearning,
  MoveBoxPokemonToPartyResult,
  MovePartyPokemonToBoxResult,
  PlayerPokemon,
  PlayerPokemonMove,
  ReplacePokemonMoveResult,
  SetActivePartySlotResult,
  SwapPartyPokemonWithBoxResult,
  UpdatePokemonInPartySlotResult,
  LocalPlayerState,
} from "../../contracts/game-state";

import type { PlayerChange } from "../player/player-change";

import {
  compactPartySlots,
  getPartySlot,
  getPokemonIdentityKey,
  healLocalPlayer,
  isValidMoveIndex,
  isValidPartySlotIndex,
  normalizeBoxIndex,
  setActivePartyPokemon,
} from "../player/player-helpers";

export function healCurrentParty(localPlayer: LocalPlayerState): PlayerChange<void> {
  if (localPlayer.party.length === 0) {
    return {
      player: localPlayer,
      changed: false,
      result: undefined,
    };
  }
  return {
    player: healLocalPlayer(localPlayer),
    changed: true,
    result: undefined,
  };
}

export function setStarterPokemon(
  localPlayer: LocalPlayerState,
  pokemon: PlayerPokemon,
): PlayerChange<void> {
  return {
    player: setActivePartyPokemon(localPlayer, pokemon),
    changed: true,
    result: undefined,
  };
}

export function updateActivePokemon(
  localPlayer: LocalPlayerState,
  pokemon: PlayerPokemon,
): PlayerChange<void> {
  return {
    player: setActivePartyPokemon(localPlayer, pokemon),
    changed: true,
    result: undefined,
  };
}

export function addPokemonToParty(
  localPlayer: LocalPlayerState,
  pokemon: PlayerPokemon,
): PlayerChange<AddPokemonToPartyResult> {
  const occupiedSlotIndices = new Set(
    localPlayer.party.map(function mapItem(slot) {
      return slot.slotIndex;
    }),
  );
  const slotIndex = Array.from(
    { length: PLAYER_PARTY_SLOT_COUNT },
    function callback(_, candidateSlotIndex) {
      return candidateSlotIndex;
    },
  ).find(function findItem(candidateSlotIndex) {
    return !occupiedSlotIndices.has(candidateSlotIndex);
  });
  if (slotIndex === undefined) {
    const boxIndex = localPlayer.pokemonBox.length;
    return {
      player: {
        ...localPlayer,
        // As in the original, the box restores HP, PP and status, even right after a catch.
        pokemonBox: [...localPlayer.pokemonBox, healPokemon(pokemon)],
      },
      changed: true,
      result: { ok: true, destination: "box", boxIndex },
    };
  }
  return {
    player: {
      ...localPlayer,
      party: [
        ...localPlayer.party,
        {
          slotIndex,
          pokemon,
        },
      ].sort(function compareItems(left, right) {
        return left.slotIndex - right.slotIndex;
      }),
    },
    changed: true,
    result: { ok: true, destination: "party", slotIndex },
  };
}

export function movePartyPokemonToBox(
  localPlayer: LocalPlayerState,
  slotIndex: number,
): PlayerChange<MovePartyPokemonToBoxResult> {
  if (!isValidPartySlotIndex(slotIndex)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-slot" },
    };
  }
  const partySlot = getPartySlot(localPlayer, slotIndex);
  const pokemon = partySlot?.pokemon;
  if (!pokemon) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "empty-slot" },
    };
  }
  const nextParty = compactPartySlots(
    localPlayer.party.filter(slot => slot.slotIndex !== slotIndex),
  );
  const activePokemon = getPartySlot(localPlayer, localPlayer.activePartySlotIndex)?.pokemon;
  const retainedSlot = nextParty.find(slot => slot.pokemon === activePokemon);
  const nextLead = findBattleReadyPartySlot(nextParty, retainedSlot?.slotIndex);
  // compactPartySlots removes empty slots, so length counts only Pokémon.
  // An already fainted party can still store a member, but never its last one.
  if (nextParty.length === 0 || (isPartyPokemonBattleReady(pokemon) && !nextLead)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "last-pokemon" },
    };
  }
  const nextBoxIndex = localPlayer.pokemonBox.length;
  return {
    player: {
      ...localPlayer,
      activePartySlotIndex: nextLead?.slotIndex ?? retainedSlot?.slotIndex ?? 0,
      party: nextParty,
      pokemonBox: [...localPlayer.pokemonBox, healPokemon(pokemon)],
    },
    changed: true,
    result: { ok: true, destination: "box", boxIndex: nextBoxIndex },
  };
}

export function moveBoxPokemonToParty(
  localPlayer: LocalPlayerState,
  boxIndex: number,
): PlayerChange<MoveBoxPokemonToPartyResult> {
  const normalizedBoxIndex = normalizeBoxIndex(boxIndex);
  const pokemon =
    normalizedBoxIndex === null ? undefined : localPlayer.pokemonBox[normalizedBoxIndex];
  if (!pokemon || normalizedBoxIndex === null) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-box-index" },
    };
  }
  const nextParty = compactPartySlots(localPlayer.party);
  if (nextParty.length >= PLAYER_PARTY_SLOT_COUNT) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "party-full" },
    };
  }
  const slotIndex = nextParty.length;
  const nextBox = localPlayer.pokemonBox.filter(function filterItem(_, index) {
    return index !== normalizedBoxIndex;
  });
  return {
    player: {
      ...localPlayer,
      party: [
        ...nextParty,
        {
          slotIndex,
          pokemon,
        },
      ],
      pokemonBox: nextBox,
    },
    changed: true,
    result: { ok: true, destination: "party", slotIndex },
  };
}

export function swapPartyPokemonWithBox(
  localPlayer: LocalPlayerState,
  slotIndex: number,
  boxIndex: number,
): PlayerChange<SwapPartyPokemonWithBoxResult> {
  if (!isValidPartySlotIndex(slotIndex)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-slot" },
    };
  }
  const normalizedBoxIndex = normalizeBoxIndex(boxIndex);
  const partySlot = getPartySlot(localPlayer, slotIndex);
  const partyPokemon = partySlot?.pokemon;
  const boxPokemon =
    normalizedBoxIndex === null ? undefined : localPlayer.pokemonBox[normalizedBoxIndex];
  if (!partyPokemon) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "empty-slot" },
    };
  }
  if (!boxPokemon || normalizedBoxIndex === null) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-box-index" },
    };
  }
  if (slotIndex === localPlayer.activePartySlotIndex && !isPartyPokemonBattleReady(boxPokemon)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "fainted-active-replacement" },
    };
  }
  const nextParty = localPlayer.party.map(slot =>
    slot.slotIndex === slotIndex ? { ...slot, pokemon: boxPokemon } : slot,
  );
  if (isPartyPokemonBattleReady(partyPokemon) && !findBattleReadyPartySlot(nextParty)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "last-pokemon" },
    };
  }
  return {
    player: {
      ...localPlayer,
      party: nextParty,
      pokemonBox: localPlayer.pokemonBox.map(function mapItem(pokemon, index) {
        return index === normalizedBoxIndex ? healPokemon(partyPokemon) : pokemon;
      }),
    },
    changed: true,
    result: { ok: true },
  };
}

export function setActivePartySlot(
  localPlayer: LocalPlayerState,
  slotIndex: number,
): PlayerChange<SetActivePartySlotResult> {
  if (!isValidPartySlotIndex(slotIndex)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-slot" },
    };
  }
  const partySlot = getPartySlot(localPlayer, slotIndex);
  if (!partySlot?.pokemon) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "empty-slot" },
    };
  }
  if (partySlot.pokemon.status === "fainted") {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "fainted" },
    };
  }
  return {
    player: {
      ...localPlayer,
      activePartySlotIndex: slotIndex,
    },
    changed: true,
    result: { ok: true },
  };
}

export function updatePokemonInPartySlot(
  localPlayer: LocalPlayerState,
  slotIndex: number,
  pokemon: PlayerPokemon,
): PlayerChange<UpdatePokemonInPartySlotResult> {
  if (!isValidPartySlotIndex(slotIndex)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-slot" },
    };
  }
  const partySlot = getPartySlot(localPlayer, slotIndex);
  if (!partySlot?.pokemon) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "empty-slot" },
    };
  }
  return {
    player: {
      ...localPlayer,
      party: localPlayer.party.map(function mapItem(slot) {
        return slot.slotIndex === slotIndex ? { ...slot, pokemon } : slot;
      }),
    },
    changed: true,
    result: { ok: true },
  };
}

export function replacePokemonMove(
  localPlayer: LocalPlayerState,
  slotIndex: number,
  moveIndex: number,
  move: PlayerPokemonMove,
): PlayerChange<ReplacePokemonMoveResult> {
  if (!isValidPartySlotIndex(slotIndex)) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-slot" },
    };
  }
  const partySlot = getPartySlot(localPlayer, slotIndex);
  if (!partySlot?.pokemon) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "empty-slot" },
    };
  }
  const pokemon = partySlot.pokemon;
  const moves = partySlot.pokemon.moves ?? [];
  if (!isValidMoveIndex(moveIndex) || !moves[moveIndex]) {
    return {
      player: localPlayer,
      changed: false,
      result: { ok: false, reason: "invalid-move-index" },
    };
  }
  return {
    player: {
      ...localPlayer,
      party: localPlayer.party.map(function mapItem(slot) {
        return slot.slotIndex === slotIndex
          ? {
              ...slot,
              pokemon: {
                ...pokemon,
                moves: moves.map(function mapItem(candidate, index) {
                  return index === moveIndex ? move : candidate;
                }),
              },
            }
          : slot;
      }),
    },
    changed: true,
    result: { ok: true },
  };
}

function isSameDeferredMoveLearning(left: DeferredMoveLearning, right: DeferredMoveLearning) {
  return left.pokemonKey === right.pokemonKey && left.move.id === right.move.id;
}

export function deferMoveLearnings(
  localPlayer: LocalPlayerState,
  learnings: ReadonlyArray<DeferredMoveLearning>,
): PlayerChange<void> {
  const current = localPlayer.deferredMoveLearnings ?? [];
  const added = learnings.filter(
    (learning, index) =>
      !current.some(existing => isSameDeferredMoveLearning(existing, learning)) &&
      learnings.findIndex(other => isSameDeferredMoveLearning(other, learning)) === index,
  );
  if (added.length === 0) return { player: localPlayer, changed: false, result: undefined };
  return {
    player: { ...localPlayer, deferredMoveLearnings: [...current, ...added] },
    changed: true,
    result: undefined,
  };
}

export function resolveDeferredMoveLearning(
  localPlayer: LocalPlayerState,
  learning: DeferredMoveLearning,
  moveIndex: number | null,
): PlayerChange<void> {
  const current = localPlayer.deferredMoveLearnings ?? [];
  if (!current.some(existing => isSameDeferredMoveLearning(existing, learning)))
    return { player: localPlayer, changed: false, result: undefined };
  const remaining = current.filter(existing => !isSameDeferredMoveLearning(existing, learning));
  // Identical individual values are possible; only the first match learns the move.
  const target = localPlayer.party.find(
    slot => slot.pokemon && getPokemonIdentityKey(slot.pokemon) === learning.pokemonKey,
  );
  const party =
    moveIndex === null || !target
      ? localPlayer.party
      : localPlayer.party.map(slot => {
          const pokemon = slot.pokemon;
          if (slot !== target || !pokemon) return slot;
          const moves = pokemon.moves ?? [];
          if (moves.some(move => move.id === learning.move.id) || !isValidMoveIndex(moveIndex))
            return slot;
          // A free slot appends; otherwise the chosen move is forgotten.
          if (moveIndex >= moves.length) {
            return moves.length < 4
              ? { ...slot, pokemon: { ...pokemon, moves: [...moves, learning.move] } }
              : slot;
          }
          return {
            ...slot,
            pokemon: {
              ...pokemon,
              moves: moves.map((move, index) => (index === moveIndex ? learning.move : move)),
            },
          };
        });
  return {
    player: {
      ...localPlayer,
      party,
      deferredMoveLearnings: remaining.length > 0 ? remaining : undefined,
    },
    changed: true,
    result: undefined,
  };
}
