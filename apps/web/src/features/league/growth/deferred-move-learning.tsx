"use client";

import { useState } from "react";
import { MobileTaskScreen } from "@/components/poke-lounge/mobile/mobile-task-screen";
import { getPokeLoungeCopy } from "@/components/poke-lounge/poke-lounge-copy";
import {
  localizeMoveName,
  localizePokemonName,
} from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { MoveLearningPanel } from "@/components/poke-lounge/runtime/game/ui/move-learning-panel";
import { getPokemonIdentityKey } from "@/features/poke-lounge/domain/player/player-helpers";
import type { LeagueLocale } from "../contract";
import type { GrowthSession } from "./growth-session";

/** Offers a move left unchosen by a badge or interrupted wild battle, on the wild battle's screen. */
export function DeferredMoveLearning({
  session,
  locale,
}: {
  session: GrowthSession;
  locale: LeagueLocale;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [askingSkip, setAskingSkip] = useState(false);
  const player = session.store.getCurrentLocalPlayer();
  const learning = player.deferredMoveLearnings?.[0];
  if (!learning) return null;
  const pokemon = [
    ...player.party.flatMap(s => (s.pokemon ? [s.pokemon] : [])),
    ...player.pokemonBox,
  ].find(p => getPokemonIdentityKey(p) === learning.pokemonKey);
  const copy = getPokeLoungeCopy(locale);
  const closeConfirmation = () => {
    setChosen(null);
    setAskingSkip(false);
  };
  const resolve = (index: number | null) => {
    closeConfirmation();
    session.store.resolveDeferredMoveLearning(learning, index);
  };
  return (
    <MobileTaskScreen
      title={copy.game.moveReplacementTitle}
      name="battle-move-replacement"
      backLabel={copy.mobile.back}
    >
      <MoveLearningPanel
        key={`${learning.pokemonKey}:${learning.move.id}`}
        copy={copy}
        className="h-full"
        pending={{
          pokemonName: localizePokemonName(pokemon?.name ?? "", locale),
          newMoveId: learning.move.id,
          newMoveName: localizeMoveName(learning.move.name, locale),
          newMoveMaxPp: learning.move.maxPp,
          confirmationIndex: chosen,
          skipChoice: askingSkip ? "keep" : null,
        }}
        moves={(pokemon?.moves ?? []).map((move, index) => ({
          ...move,
          index,
          name: localizeMoveName(move.name, locale),
        }))}
        onSelect={setChosen}
        onConfirm={() => resolve(chosen)}
        onCancel={closeConfirmation}
        onSkip={() => setAskingSkip(true)}
        onConfirmSkip={() => resolve(null)}
      />
    </MobileTaskScreen>
  );
}
