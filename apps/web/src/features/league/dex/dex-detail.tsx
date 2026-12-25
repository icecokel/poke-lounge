"use client";

import type { MutableRefObject } from "react";
import { ChevronLeft, ChevronRight, Volume2 } from "lucide-react";
import {
  Button,
  Heading,
  IconButton,
  Notice,
  Panel,
  Progress,
  Text,
} from "@/components/poke-lounge/ui-kit";
import { localizeTypeName } from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { MoveTypeLabel } from "@/components/poke-lounge/runtime/game/ui/move-type-label";
import { playPokeLoungeCry } from "@/components/poke-lounge/runtime/game/audio/poke-lounge-audio";
import { getAbilityDetails } from "@/features/poke-lounge/presentation/battle/move-details";
import type { LeagueLocale } from "../contract";
import { moveName, speciesName } from "../battle/lead-picker";
import { formatKst } from "../shell/kst";
import type { DexCopy } from "./copy";
import {
  evolutionLevel,
  getDexEvolutionTree,
  getDexLevelUpMoves,
  getDexSpecies,
  type DexEvolutionNode,
} from "./data";
import { DexSprite, pad, type DexRecord } from "./dex-entry";
import styles from "./dex.module.css";

export function DexDetail({
  speciesId,
  locale,
  copy,
  records,
  headingRef,
  canStep,
  onBack,
  onStep,
  onOpen,
}: {
  speciesId: number;
  locale: LeagueLocale;
  copy: DexCopy;
  records: Map<number, DexRecord>;
  headingRef: MutableRefObject<HTMLHeadingElement | null>;
  canStep: boolean;
  onBack(): void;
  onStep(delta: 1 | -1): void;
  onOpen(id: number): void;
}) {
  const species = getDexSpecies(speciesId);
  const record = records.get(speciesId);
  const caught = record?.caughtAtMs != null;
  const name = speciesName(speciesId, locale);
  const statLabels = [
    copy.hp,
    copy.attack,
    copy.defense,
    copy.specialAttack,
    copy.specialDefense,
    copy.speed,
  ];
  return (
    <article className={styles.detail} aria-labelledby={`dex-detail-${speciesId}`}>
      <nav className={styles.detailNav}>
        <IconButton
          label={copy.previous}
          disabled={!canStep}
          onClick={() => onStep(-1)}
          icon={<ChevronLeft size={18} aria-hidden="true" />}
        />
        <Button size="small" onClick={onBack}>
          {copy.back}
        </Button>
        <IconButton
          label={copy.next}
          disabled={!canStep}
          onClick={() => onStep(1)}
          icon={<ChevronRight size={18} aria-hidden="true" />}
        />
      </nav>
      <Panel padding={3} className={styles.card}>
        <Heading
          level={3}
          id={`dex-detail-${speciesId}`}
          ref={headingRef}
          tabIndex={-1}
          className={styles.cardTitle}
        >
          <span className={styles.number}>No.{pad(speciesId)}</span>
          <span>{name}</span>
          {caught && <span className={styles.ball} role="img" aria-label={copy.caughtMark} />}
        </Heading>
        <div className={styles.portrait}>
          <figure>
            <DexSprite speciesId={speciesId} className={styles.large} />
            <figcaption>{copy.front}</figcaption>
          </figure>
          <figure>
            <DexSprite speciesId={speciesId} side="back" className={styles.large} />
            <figcaption>{copy.backSprite}</figcaption>
          </figure>
        </div>
        <div className={styles.typeRow}>
          <span className="sr-only">{copy.types}</span>
          {species?.types.map(type => (
            <MoveTypeLabel
              key={type.id}
              typeId={type.id}
              type={localizeTypeName(type.name, locale)}
              locale={locale}
            />
          ))}
          <Button size="small" className={styles.cry} onClick={() => playPokeLoungeCry(speciesId)}>
            <Volume2 size={16} aria-hidden="true" />
            {copy.cry}
          </Button>
        </div>
        <dl className={styles.facts}>
          {record && (
            <div>
              <dt>{copy.firstSeen}</dt>
              <dd>{formatKst(record.seenAtMs, locale)}</dd>
            </div>
          )}
          {record?.caughtAtMs != null && (
            <div>
              <dt>{copy.firstCaught}</dt>
              <dd>{formatKst(record.caughtAtMs, locale)}</dd>
            </div>
          )}
        </dl>
      </Panel>
      {!caught || !species ? (
        <Notice announce={false}>{copy.locked}</Notice>
      ) : (
        <>
          <Panel asChild padding={3}>
            <section className={styles.section} aria-label={copy.stats}>
              <h4>{copy.stats}</h4>
              <dl className={styles.stats}>
                {species.baseStats.map((value, index) => (
                  <div key={statLabels[index]} className={styles.stat}>
                    <dt>{statLabels[index]}</dt>
                    <dd>
                      <span className={styles.statValue}>{value}</span>
                      <Progress
                        label={statLabels[index]}
                        value={value}
                        max={255}
                        tone={value >= 120 ? "info" : value >= 80 ? "success" : "warning"}
                        showValue={false}
                      />
                    </dd>
                  </div>
                ))}
                <div className={styles.stat} data-total="">
                  <dt>{copy.total}</dt>
                  <dd>
                    <span className={styles.statValue}>
                      {species.baseStats.reduce((sum, value) => sum + value, 0)}
                    </span>
                  </dd>
                </div>
              </dl>
            </section>
          </Panel>
          <DexAbilities abilityIds={species.abilityIds} locale={locale} copy={copy} />
          <Panel asChild padding={3}>
            <section className={styles.section} aria-label={copy.catchRate}>
              <dl className={styles.facts}>
                <div>
                  <dt>{copy.catchRate}</dt>
                  <dd>{copy.catchRateValue(species.catchRate)}</dd>
                </div>
                <div>
                  <dt>{copy.gender}</dt>
                  <dd>{genderText(species.genderRatio, copy)}</dd>
                </div>
                <div>
                  <dt>{copy.growth}</dt>
                  <dd>{copy.growthRate(species.growthRate)}</dd>
                </div>
                {species.eggCycles !== null && (
                  <div>
                    <dt>{copy.eggCycles}</dt>
                    <dd>{species.eggCycles}</dd>
                  </div>
                )}
              </dl>
            </section>
          </Panel>
          <Panel asChild padding={3}>
            <section className={styles.section} aria-label={copy.evolution}>
              <h4>{copy.evolution}</h4>
              <DexEvolutionLine
                tree={getDexEvolutionTree(speciesId)}
                current={speciesId}
                locale={locale}
                copy={copy}
                records={records}
                onOpen={onOpen}
              />
            </section>
          </Panel>
          <DexMoves speciesId={speciesId} locale={locale} copy={copy} />
        </>
      )}
    </article>
  );
}

function genderText(ratio: number, copy: DexCopy) {
  if (ratio === 255) return copy.genderless;
  if (ratio === 0) return copy.maleOnly;
  if (ratio === 254) return copy.femaleOnly;
  const female = Math.round((ratio / 256) * 1000) / 10;
  return `${copy.male} ${Math.round((100 - female) * 10) / 10}% · ${copy.female} ${female}%`;
}

function DexAbilities({
  abilityIds,
  locale,
  copy,
}: {
  abilityIds: number[];
  locale: LeagueLocale;
  copy: DexCopy;
}) {
  // Ability text exists only in Korean; other languages show no ability section at all.
  const abilities = abilityIds.flatMap(id => {
    const details = getAbilityDetails(id, locale);
    return details ? [{ id, ...details }] : [];
  });
  if (!abilities.length) return null;
  return (
    <Panel asChild padding={3}>
      <section className={styles.section} aria-label={copy.abilities}>
        <h4>{copy.abilities}</h4>
        <dl className={styles.abilities}>
          {abilities.map(ability => (
            <div key={ability.id}>
              <dt>{ability.name}</dt>
              <dd>{ability.description}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Panel>
  );
}

function DexEvolutionLine({
  tree,
  current,
  locale,
  copy,
  records,
  onOpen,
}: {
  tree: DexEvolutionNode;
  current: number;
  locale: LeagueLocale;
  copy: DexCopy;
  records: Map<number, DexRecord>;
  onOpen(id: number): void;
}) {
  if (!tree.children.length)
    return (
      <Text tone="muted" size="small">
        {copy.noEvolution}
      </Text>
    );
  // Stages left to right; a branching stage (Eevee, Tyrogue…) stacks its members.
  const stages: DexEvolutionNode[][] = [];
  const walk = (nodes: DexEvolutionNode[], depth: number) => {
    if (!nodes.length) return;
    (stages[depth] ??= []).push(...nodes);
    for (const node of nodes) walk(node.children, depth + 1);
  };
  walk([tree], 0);
  return (
    <ol className={styles.evolution}>
      {stages.map((members, depth) => (
        <li key={depth} className={styles.stage}>
          {depth > 0 && <ChevronRight className={styles.arrow} size={16} aria-hidden="true" />}
          <ul>
            {members.map(member => {
              const seen = records.has(member.speciesId);
              const level = evolutionLevel(member.via);
              const label = seen ? speciesName(member.speciesId, locale) : copy.unknownName;
              return (
                <li key={member.speciesId}>
                  <Button
                    size="small"
                    className={styles.member}
                    data-current={member.speciesId === current || undefined}
                    aria-current={member.speciesId === current || undefined}
                    disabled={!seen || member.speciesId === current}
                    onClick={() => onOpen(member.speciesId)}
                  >
                    {seen ? (
                      <DexSprite speciesId={member.speciesId} className={styles.icon} />
                    ) : (
                      <span className={styles.icon} />
                    )}
                    <span>
                      {label}
                      {level !== null && <small>{copy.evolveLevel(level)}</small>}
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function DexMoves({
  speciesId,
  locale,
  copy,
}: {
  speciesId: number;
  locale: LeagueLocale;
  copy: DexCopy;
}) {
  const moves = getDexLevelUpMoves(speciesId);
  if (!moves.length) return null;
  return (
    <Panel asChild padding={3}>
      <section className={styles.section} aria-label={copy.moves}>
        <h4>{copy.moves}</h4>
        <table className={styles.moves}>
          <thead>
            <tr>
              <th scope="col">{copy.level}</th>
              <th scope="col">{copy.types}</th>
              <th scope="col">{copy.move}</th>
            </tr>
          </thead>
          <tbody>
            {moves.map((move, index) => {
              let label: string;
              try {
                label = moveName(move.moveId, locale);
              } catch {
                label = `#${move.moveId}`;
              }
              return (
                <tr key={`${move.level}:${move.moveId}:${index}`}>
                  <td>{move.level}</td>
                  <td>
                    {move.typeName !== null && (
                      <MoveTypeLabel
                        typeId={move.typeId ?? undefined}
                        type={localizeTypeName(move.typeName, locale)}
                        locale={locale}
                      />
                    )}
                  </td>
                  <th scope="row">{label}</th>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </Panel>
  );
}
