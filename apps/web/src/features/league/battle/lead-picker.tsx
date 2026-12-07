"use client";

import { useState } from "react";
import { PixelButton, PixelPanel } from "@/components/poke-lounge/ui/poke-lounge-ui-primitives";
import { getBattlePokemonAssets } from "@/components/poke-lounge/runtime/game/battle/battle-pokemon-assets";
import {
  getRuntimePokemonSpeciesSummary,
  getRuntimeMoveName,
} from "@/components/poke-lounge/runtime/game/data/game-data-json";
import {
  localizePokemonName,
  localizeMoveName,
} from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { getAbilityDetails } from "@/features/poke-lounge/presentation/battle/move-details";
import type { LeagueBattleParty, LeagueLocale } from "../contract";
import { getLeagueCopy, leagueText } from "../shell/copy";

export function speciesName(id: number, locale: LeagueLocale): string {
  return localizePokemonName(getRuntimePokemonSpeciesSummary(id)?.name ?? `#${id}`, locale);
}
export function moveName(id: number, locale: LeagueLocale): string {
  return localizeMoveName(getRuntimeMoveName(id), locale);
}
export function PokemonIcon({ speciesId }: { speciesId: number }) {
  const sprite = getBattlePokemonAssets(speciesId).front;
  const columns = sprite.columns ?? 16,
    rows = sprite.rows ?? 16;
  return (
    <span
      aria-hidden="true"
      className="inline-block size-12 shrink-0 bg-no-repeat [image-rendering:pixelated]"
      style={{
        backgroundImage: `url(${sprite.path})`,
        backgroundSize: `${columns * 100}% ${rows * 100}%`,
        backgroundPosition: `${((sprite.frame % columns) / (columns - 1)) * 100}% ${(Math.floor(sprite.frame / columns) / (rows - 1)) * 100}%`,
      }}
    />
  );
}
const TRAINER_PORTRAIT_KEYS = new Set([
  "falkner",
  "bugsy",
  "whitney",
  "morty",
  "chuck",
  "jasmine",
  "pryce",
  "clair",
  "will",
  "koga",
  "bruno",
  "karen",
  "lance",
]);
/** League NPC portrait; registered players and unknown keys render nothing. */
export function TrainerPortrait({ npcKey, className }: { npcKey?: string; className?: string }) {
  if (!npcKey || !TRAINER_PORTRAIT_KEYS.has(npcKey)) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- 80px pixel art must not be resampled
    <img
      src={`/assets/poke-lounge/trainers/${npcKey}.png`}
      alt=""
      width={80}
      height={80}
      data-league-trainer-portrait={npcKey}
      className={`shrink-0 [image-rendering:pixelated] ${className ?? "size-20"}`}
    />
  );
}
function AbilityLine({ abilityId, locale }: { abilityId: number; locale: LeagueLocale }) {
  const ability = getAbilityDetails(abilityId, locale);
  if (!ability) return null;
  return (
    <small className="block" data-league-ability={abilityId}>
      <strong>{ability.name}</strong> · {ability.description}
    </small>
  );
}
export function LeadPicker({
  locale,
  party,
  opponent,
  opponentName,
  opponentClassName,
  opponentNpcKey,
  matchLabel,
  onChoose,
  onAbort,
  mode,
}: {
  locale: LeagueLocale;
  party: LeagueBattleParty;
  opponent: LeagueBattleParty;
  opponentName: string;
  opponentClassName?: string;
  opponentNpcKey?: string;
  matchLabel?: string;
  onChoose(slot: number): void;
  onAbort(): void;
  mode: "badge" | "league";
}) {
  const text = getLeagueCopy(locale);
  const [selected, setSelected] = useState(party.activeSlotIndex);
  const valid = party.members.some(m => m.slotIndex === selected && m.currentHp > 0);
  return (
    <div className="grid gap-5">
      <div className="flex items-end gap-3">
        <TrainerPortrait npcKey={opponentNpcKey} />
        <h2 className="text-xl font-bold">
          {matchLabel} · {opponentClassName && `${opponentClassName} `}
          {opponentName}
        </h2>
      </div>
      <details className="rounded-lg border p-3" open>
        <summary>{leagueText(locale, "상대 파티", "Opponent party", "相手のパーティ")}</summary>
        <ul className="grid gap-2 sm:grid-cols-2">
          {opponent.members.map(m => (
            <li key={m.slotIndex} className="flex items-center gap-2">
              <PokemonIcon speciesId={m.speciesId} />
              <div>
                {speciesName(m.speciesId, locale)} Lv{m.level}
                <ul className="text-sm">
                  {m.moves.map(move => (
                    <li key={move.moveId}>{moveName(move.moveId, locale)}</li>
                  ))}
                </ul>
                <AbilityLine abilityId={m.abilityId} locale={locale} />
              </div>
            </li>
          ))}
        </ul>
      </details>
      <h3 className="font-bold">
        {leagueText(locale, "선두를 선택하세요", "Choose your lead", "先頭を選んでください")}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {party.members.map(m => (
          <PixelButton
            className="justify-start gap-2 p-3 whitespace-normal"
            disabled={m.currentHp <= 0}
            selected={selected === m.slotIndex}
            aria-pressed={selected === m.slotIndex}
            key={m.slotIndex}
            onClick={() => setSelected(m.slotIndex)}
          >
            <PokemonIcon speciesId={m.speciesId} />
            <span>
              {speciesName(m.speciesId, locale)} Lv{m.level}
              <small className="block">
                HP {m.currentHp}/{m.maxHp}
              </small>
              <AbilityLine abilityId={m.abilityId} locale={locale} />
            </span>
          </PixelButton>
        ))}
      </div>
      <PixelPanel className="flex flex-wrap gap-3 p-3">
        <PixelButton className="px-4 py-3" disabled={!valid} onClick={() => onChoose(selected)}>
          {text.confirm}
        </PixelButton>
        <PixelButton className="px-4 py-3" onClick={onAbort}>
          {mode === "league"
            ? leagueText(locale, "도전 포기", "Forfeit challenge", "挑戦をあきらめる")
            : text.cancel}
        </PixelButton>
      </PixelPanel>
    </div>
  );
}
