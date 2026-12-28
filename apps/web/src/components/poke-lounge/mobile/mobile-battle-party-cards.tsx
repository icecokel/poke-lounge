"use client";
import { PokemonName } from "@/components/poke-lounge/ui/pokemon-name";
import type { ReactNode } from "react";
import type { MobileBattlePartyOption } from "@/features/poke-lounge/contracts/battle-controls";
import type { PokeLoungeCopy } from "../poke-lounge-copy";
import { getPokemonStatusLabel } from "../runtime/game/i18n/runtime-game-localization";
import { MobilePokemonThumbnail } from "./mobile-selection-cards";
import { pokemonHealth } from "./mobile-selection-model";
import { getMobileUiCopy } from "./mobile-ui-copy";
import styles from "./mobile-battle-party-cards.module.css";

/** Shows up to six battle party cards at once. `growing` is for a page that takes its height
 *  from the cards; otherwise the cards fit the height their parent already has. */
export function MobileBattlePartyGrid({
  children,
  growing,
}: {
  children: ReactNode;
  growing: boolean;
}) {
  return (
    <div className={growing ? styles.growing : styles.measured}>
      <div className={styles.grid}>{children}</div>
    </div>
  );
}

/** A native button in the battle's own colours, like the deck's other pixel controls; the ui-kit
 *  Button and its tokens are for ordinary screens. MobilePokemonCard stays separate: it is made
 *  for the field's scrolling lists, and six cards of its height do not fit the battle dock. */
export function MobileBattlePartyCard({
  copy,
  pokemon,
  selected,
  disabled,
  onSelect,
}: {
  copy: PokeLoungeCopy;
  pokemon: MobileBattlePartyOption;
  selected: boolean;
  disabled: boolean;
  onSelect(): void;
}) {
  const text = getMobileUiCopy(copy.locale);
  const health = pokemonHealth(pokemon.currentHp, pokemon.maxHp);
  const status = pokemon.isFainted
    ? copy.game.statusLabel.fainted
    : getPokemonStatusLabel(pokemon.status, copy.locale);
  return (
    <button
      type="button"
      className={styles.card}
      disabled={disabled}
      aria-pressed={selected}
      data-poke-lounge-pokemon-card={pokemon.slotIndex}
      data-current={pokemon.isCurrent}
      data-health={health?.level}
      data-fainted={pokemon.isFainted || undefined}
      data-selected={selected}
      onClick={onSelect}
    >
      <MobilePokemonThumbnail sprite={pokemon.sprite} className={styles.thumbnail} />
      <span className={styles.name}>
        <strong>
          <PokemonName pokemon={pokemon} locale={copy.locale} />
        </strong>
        <small>Lv.{pokemon.level}</small>
      </span>
      {health ? (
        <span className={styles.health}>
          <span
            className={styles.meter}
            role="meter"
            aria-label={`${pokemon.name} HP`}
            aria-valuenow={health.current}
            aria-valuemin={0}
            aria-valuemax={health.max}
          >
            <span style={{ width: `${health.ratio * 100}%` }} />
          </span>
          {selected ? (
            <span className={styles.check} aria-hidden="true">
              ✓
            </span>
          ) : null}
        </span>
      ) : null}
      <span className={styles.meta}>
        <span>{health ? `${health.current}/${health.max}` : text.missing}</span>
        {status ? <strong>{status}</strong> : null}
        {/* A fainted Pokémon has left the field; its status already says so. */}
        {pokemon.isCurrent && !pokemon.isFainted ? (
          <span>{copy.game.currentBattler}</span>
        ) : !pokemon.canSwitch && !pokemon.isFainted ? (
          // Every healthy benched card can switch or none can; then the footer shows everyone why.
          <span className="sr-only">{text.cannotSwitch}</span>
        ) : null}
        {selected ? <span className="sr-only">{text.selected}</span> : null}
      </span>
    </button>
  );
}
