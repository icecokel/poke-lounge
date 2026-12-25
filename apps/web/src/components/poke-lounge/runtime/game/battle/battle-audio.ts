import {
  playPokeLoungeBgm,
  playPokeLoungeCry,
  playPokeLoungeSfx,
  stopPokeLoungeBgm,
} from "../audio/poke-lounge-audio";

export function playBattleTransitionSound(): void {
  stopPokeLoungeBgm("field-day");
  playPokeLoungeSfx("battle-transition");
}

export function playWildBattleBgm(): void {
  playPokeLoungeBgm("wild-battle");
}

export function stopWildBattleBgm(): void {
  stopPokeLoungeBgm("wild-battle");
}

export function playPartyHealSound(): void {
  playPokeLoungeSfx("battle-start", { volume: 0.65 });
}

export function playBattleHitSound(): void {
  playPokeLoungeSfx("battle-hit");
}

export function playPokemonFaintCry(speciesId: number): void {
  playPokeLoungeCry(speciesId);
}

export function playPokemonFaintSound(): void {
  playPokeLoungeSfx("pokemon-faint");
}

export function playBattleConfirmSound(): void {
  playPokeLoungeSfx("button-confirm");
}

export function playBattleCancelSound(): void {
  playPokeLoungeSfx("button-cancel");
}

const BATTLE_OPENING_PLAYER_CRY_DELAY_MS = 900;

/**
 * Plays a cry when the Pokemon standing on one side of the field changes.
 * `key` identifies that Pokemon for the battle (party slot and species); the same key seen
 * again, such as on every re-render, stays silent. When both sides appear together at the
 * start of a battle the player's cry waits so the two do not overlap.
 */
export function createBattleCryTracker(): {
  update(side: "player" | "opponent", key: string | null, speciesId: number | null): void;
  reset(): void;
} {
  const current: Record<"player" | "opponent", string | null> = { player: null, opponent: null };
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    update(side, key, speciesId) {
      if (current[side] === key) return;
      const opening = side === "player" && current.player === null;
      current[side] = key;
      if (key === null || !speciesId) return;
      if (!opening) {
        playPokeLoungeCry(speciesId);
        return;
      }
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (current.player === key) playPokeLoungeCry(speciesId);
      }, BATTLE_OPENING_PLAYER_CRY_DELAY_MS);
    },
    reset() {
      clearTimeout(timer);
      current.player = null;
      current.opponent = null;
    },
  };
}
