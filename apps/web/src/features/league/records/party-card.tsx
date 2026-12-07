"use client";

import { useId, useState, type CSSProperties } from "react";
import { getGen4TypeName } from "@poke-lounge/battle/adventure/battle/battle-rom-data";
import {
  getRuntimePokemonMoveDetails,
  getRuntimePokemonSpeciesSummary,
} from "@/components/poke-lounge/runtime/game/data/game-data-json";
import { localizeTypeName } from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import {
  MoveTypeLabel,
  getMoveTypeColor,
} from "@/components/poke-lounge/runtime/game/ui/move-type-label";
import type { StandingEntry } from "../api/league";
import type { LeagueLocale } from "../contract";
import { PokemonIcon, speciesName, moveName } from "../battle/lead-picker";
import { getRecordsCopy } from "./copy";
import { leagueRoleParts } from "./role";
import { leagueOpponentName } from "../npc-name";
import styles from "./party-card.module.css";

type Member = StandingEntry["publicParty"][number];

const MEDALS: Record<number, string> = { 1: styles.gold, 2: styles.silver, 3: styles.bronze };
const NEUTRAL_TYPE = "#8a958b";

function typeName(typeId: number, locale: LeagueLocale) {
  return localizeTypeName(getGen4TypeName(typeId), locale);
}

function firstTypeColor(member: Member, namesReady: boolean) {
  const typeId = namesReady
    ? getRuntimePokemonSpeciesSummary(member.speciesId)?.typeIds[0]
    : undefined;
  return typeId === undefined ? NEUTRAL_TYPE : getMoveTypeColor(typeId);
}

/** One ranked trainer: a rank band, the party as tappable icons, and the open member's moves. */
export function PartyCard({
  entry,
  locale,
  namesReady,
  isMe = false,
}: {
  entry: StandingEntry;
  locale: LeagueLocale;
  namesReady: boolean;
  isMe?: boolean;
}) {
  const { role, party } = leagueRoleParts(entry.position, entry.kind, locale);
  const [open, setOpen] = useState<number | null>(null);
  const movesId = useId();
  const openMember = open === null ? undefined : entry.publicParty[open];
  return (
    <section className={styles.card}>
      <header className={styles.head}>
        <h3 className={styles.title}>
          <span className={`${styles.medal} ${MEDALS[entry.position] ?? ""}`}>
            {entry.position}
          </span>
          <span className="sr-only">. </span>
          <span className={styles.name}>{leagueOpponentName(entry, locale)}</span>
        </h3>
        <p className={styles.tags}>
          <span
            className={`${styles.tag} ${entry.position === 1 ? styles.champion : styles.elite}`}
          >
            {role}
          </span>
          <span className="sr-only"> · </span>
          <span className={`${styles.tag} ${styles.source}`}>{party}</span>
          {isMe && (
            <>
              <span className="sr-only"> · </span>
              <span className={`${styles.tag} ${styles.me}`}>{getRecordsCopy(locale).me}</span>
            </>
          )}
        </p>
      </header>
      <ul className={styles.party}>
        {entry.publicParty.map((member, index) => (
          <li key={index} className={styles.cell}>
            <button
              type="button"
              className={styles.member}
              style={{ "--slot-type": firstTypeColor(member, namesReady) } as CSSProperties}
              aria-expanded={open === index}
              aria-controls={movesId}
              disabled={!namesReady}
              onClick={() => setOpen(current => (current === index ? null : index))}
            >
              <span className={styles.iconWell}>
                <PokemonIcon speciesId={member.speciesId} />
              </span>
              <span className={styles.monName}>
                {namesReady ? speciesName(member.speciesId, locale) : `#${member.speciesId}`}
              </span>
              <span className={styles.level}>Lv.{member.level}</span>
            </button>
          </li>
        ))}
      </ul>
      <div id={movesId} className={styles.detail} hidden={!openMember}>
        {openMember && namesReady && <MemberMoves member={openMember} locale={locale} />}
      </div>
    </section>
  );
}

function MemberMoves({ member, locale }: { member: Member; locale: LeagueLocale }) {
  const typeIds = getRuntimePokemonSpeciesSummary(member.speciesId)?.typeIds ?? [];
  return (
    <>
      <p className={styles.detailHead}>
        <span className={styles.detailName}>
          {speciesName(member.speciesId, locale)}{" "}
          <span className={styles.level}>Lv.{member.level}</span>
        </span>
        {typeIds.map((typeId, index) => (
          <MoveTypeLabel
            key={`${typeId}-${index}`}
            type={typeName(typeId, locale)}
            typeId={typeId}
            locale={locale}
          />
        ))}
      </p>
      <ul className={styles.moves}>
        {member.moveIds.length ? (
          member.moveIds.map(id => {
            const typeId = getRuntimePokemonMoveDetails(id)?.typeId;
            return (
              <li
                key={id}
                className={styles.move}
                style={{ "--move-type": getMoveTypeColor(typeId) } as CSSProperties}
              >
                {typeId !== undefined && (
                  <>
                    <span className={styles.moveType}>{typeName(typeId, locale)}</span>
                    <span className="sr-only"> </span>
                  </>
                )}
                <span className={styles.moveName}>{moveName(id, locale)}</span>
              </li>
            );
          })
        ) : (
          <li className={`${styles.move} ${styles.moveEmpty}`}>—</li>
        )}
      </ul>
    </>
  );
}
