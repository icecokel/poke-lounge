import type { CSSProperties } from "react";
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

function typeName(typeId: number, locale: LeagueLocale) {
  return localizeTypeName(getGen4TypeName(typeId), locale);
}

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
          <PartySlot key={index} member={member} locale={locale} namesReady={namesReady} />
        ))}
      </ul>
    </section>
  );
}

function PartySlot({
  member,
  locale,
  namesReady,
}: {
  member: Member;
  locale: LeagueLocale;
  namesReady: boolean;
}) {
  const typeIds = namesReady
    ? (getRuntimePokemonSpeciesSummary(member.speciesId)?.typeIds ?? [])
    : [];
  return (
    <li
      className={styles.slot}
      style={
        {
          "--slot-type": typeIds.length ? getMoveTypeColor(typeIds[0]) : "#8a958b",
        } as CSSProperties
      }
    >
      <div className={styles.slotHead}>
        <span className={styles.iconWell}>
          <PokemonIcon speciesId={member.speciesId} />
        </span>
        <div className={styles.slotInfo}>
          <p className={styles.monLine}>
            <span className={styles.monName}>
              {namesReady ? speciesName(member.speciesId, locale) : `#${member.speciesId}`}
            </span>{" "}
            <span className={styles.level}>Lv.{member.level}</span>
          </p>
          {typeIds.length > 0 && (
            <p className={styles.types}>
              {typeIds.map((typeId, index) => (
                <MoveTypeLabel
                  key={`${typeId}-${index}`}
                  type={typeName(typeId, locale)}
                  typeId={typeId}
                  locale={locale}
                />
              ))}
            </p>
          )}
        </div>
      </div>
      {namesReady && (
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
      )}
    </li>
  );
}
