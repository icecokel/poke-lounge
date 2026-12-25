"use client";

import { ChevronRight } from "lucide-react";
import { localizePokemonName } from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { Button, Heading } from "@/components/poke-lounge/ui-kit";
import type { LeagueLocale } from "../contract";
import type { GrowthCopy } from "./copy";
import type { LeagueSaveEnvelope } from "./league-save";

/** Asks which save to keep when this browser and the server hold different ones. */
export function SaveConflictPanel({
  copy,
  locale,
  conflict,
  onChoose,
}: {
  copy: GrowthCopy;
  locale: LeagueLocale;
  conflict: { local: LeagueSaveEnvelope; remote: LeagueSaveEnvelope };
  onChoose(save: LeagueSaveEnvelope): void;
}) {
  return (
    <section className="space-y-4 px-[14px]">
      <Heading>{copy.conflict}</Heading>
      <p>{copy.conflictHelp}</p>
      {(
        [
          [copy.localSave, copy.localSaveHelp, conflict.local],
          [copy.serverSave, copy.serverSaveHelp, conflict.remote],
        ] as const
      ).map(([label, description, save]) => {
        const savedAt = new Date(save.savedAtMs);
        const party = save.game.playersById[save.game.currentPlayerId]?.party
          .flatMap(({ pokemon }) =>
            pokemon ? [`${localizePokemonName(pokemon.name, locale)} Lv${pokemon.level}`] : [],
          )
          .join(", ");
        return (
          <Button
            key={label}
            variant="secondary"
            className="w-full justify-between gap-3 px-3 py-3 text-start whitespace-normal"
            onClick={() => onChoose(save)}
          >
            <span className="grid min-w-0 gap-1 [overflow-wrap:anywhere]">
              <strong>{label}</strong>
              <span className="text-xs font-normal">{description}</span>
              <span className="text-xs font-normal">
                {copy.savedAt}{" "}
                {Number.isFinite(savedAt.getTime()) ? (
                  <time dateTime={savedAt.toISOString()}>{savedAt.toLocaleString(locale)}</time>
                ) : (
                  "—"
                )}
                {" · "}
                {copy.badges} {save.league.badges}/8
              </span>
              <span className="text-xs font-normal">
                {copy.party} · {party || "—"}
              </span>
            </span>
            <ChevronRight className="shrink-0" size={18} aria-hidden="true" />
          </Button>
        );
      })}
    </section>
  );
}
