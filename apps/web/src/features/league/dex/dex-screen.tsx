"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
} from "react";
import { ChevronLeft, ChevronRight, Volume2, X } from "lucide-react";
import {
  Button,
  EmptyState,
  Heading,
  IconButton,
  Notice,
  Panel,
  Progress,
  ScrollArea,
  Tabs,
  Text,
  TextField,
} from "@/components/poke-lounge/ui-kit";
import { getBattlePokemonAssets } from "@/components/poke-lounge/runtime/game/battle/battle-pokemon-assets";
import { getRuntimePokemonData } from "@/components/poke-lounge/runtime/game/data/game-data-json";
import { localizeTypeName } from "@/components/poke-lounge/runtime/game/i18n/runtime-game-localization";
import { MoveTypeLabel } from "@/components/poke-lounge/runtime/game/ui/move-type-label";
import { playPokeLoungeCry } from "@/components/poke-lounge/runtime/game/audio/poke-lounge-audio";
import { getAbilityDetails } from "@/features/poke-lounge/presentation/battle/move-details";
import { LeagueApiError } from "../api/core";
import { DEX_TOTAL, type DexView } from "../api/dex";
import type { LeagueLocale } from "../contract";
import { moveName, speciesName } from "../battle/lead-picker";
import { getLeagueCopy } from "../shell/copy";
import { loadLeagueGameData } from "../shell/game-data";
import { formatKst } from "../shell/kst";
import { leagueErrorMessage, useRateLimitCooldown } from "../shell/league-errors";
import { loadLeagueDex, peekLeagueDex } from "./cache";
import { getDexCopy, type DexCopy } from "./copy";
import {
  evolutionLevel,
  getDexEvolutionTree,
  getDexLevelUpMoves,
  getDexSpecies,
  type DexEvolutionNode,
} from "./data";
import { flushLeagueDexSeen, pendingLeagueDexSeen } from "./seen-reporter";
import styles from "./dex.module.css";

type Filter = "all" | "seen" | "caught" | "unseen";
const FILTERS: readonly Filter[] = ["all", "seen", "caught", "unseen"];
type DexRecord = { seenAtMs: number; caughtAtMs: number | null };
const ALL_IDS = Array.from({ length: DEX_TOTAL }, (_, index) => index + 1);

// Where the cursor was when the dex last closed, so it reopens on the same entry.
let lastCursor = 1;

const pad = (id: number) => String(id).padStart(3, "0");

function DexSprite({
  speciesId,
  side = "front",
  className,
}: {
  speciesId: number;
  side?: "front" | "back";
  className?: string;
}) {
  const sprite = getBattlePokemonAssets(speciesId)[side];
  const columns = sprite.columns ?? 16,
    rows = sprite.rows ?? 16;
  return (
    <span
      aria-hidden="true"
      className={`${styles.sprite} ${className ?? ""}`}
      style={{
        backgroundImage: `url(${sprite.path})`,
        backgroundSize: `${columns * 100}% ${rows * 100}%`,
        backgroundPosition: `${((sprite.frame % columns) / (columns - 1)) * 100}% ${(Math.floor(sprite.frame / columns) / (rows - 1)) * 100}%`,
      }}
    />
  );
}

function mustLeave(error: unknown): error is LeagueApiError {
  return error instanceof LeagueApiError && error.status === 401;
}

export function LeagueDex({
  locale,
  variant,
  onClose,
  onLeave,
  backRef,
}: {
  locale: LeagueLocale;
  variant: "page" | "field";
  onClose(): void;
  /** The account is gone (401): the host returns to its login flow. */
  onLeave?(error: unknown): void;
  /** The host's back control asks here first; true means the dex went back by itself. */
  backRef?: MutableRefObject<(() => boolean) | null>;
}) {
  const copy = getDexCopy(locale);
  const uid = useId();
  const [dex, setDex] = useState<DexView | null>(peekLeagueDex);
  const [local] = useState(pendingLeagueDexSeen);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(!dex);
  const [dataState, setDataState] = useState<"loading" | "ready" | "failed">(() =>
    getRuntimePokemonData() ? "ready" : "loading",
  );
  const blocked = useRateLimitCooldown(error);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(lastCursor);
  const [detail, setDetail] = useState<number | null>(null);
  const live = useRef(true);
  const listRef = useRef<HTMLOListElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Focus follows the cursor only after the player moved it.
  const focusRow = useRef(false);
  const leaveRef = useRef(onLeave);
  leaveRef.current = onLeave;

  const fetchDex = useCallback(async () => {
    setPending(true);
    try {
      const value = await loadLeagueDex();
      if (!live.current) return;
      setDex(value);
      setError(null);
    } catch (error) {
      if (!live.current) return;
      if (mustLeave(error) && leaveRef.current) leaveRef.current(error);
      else setError(error);
    } finally {
      if (live.current) setPending(false);
    }
  }, []);

  useEffect(() => {
    // In the field nothing else takes focus, so the keys reach the dex at once.
    if (variant === "field") titleRef.current?.focus({ preventScroll: true });
  }, [variant]);
  useEffect(() => {
    live.current = true;
    // Encounters still queued in this tab go out first when the request budget allows.
    flushLeagueDexSeen();
    if (!peekLeagueDex()) void fetchDex();
    void loadLeagueGameData().then(
      () => live.current && setDataState("ready"),
      () => live.current && setDataState("failed"),
    );
    return () => {
      live.current = false;
    };
  }, [fetchDex]);

  const records = useMemo(() => {
    const map = new Map<number, DexRecord>();
    for (const entry of dex?.entries ?? [])
      map.set(entry.speciesId, { seenAtMs: entry.seenAtMs, caughtAtMs: entry.caughtAtMs });
    for (const item of local)
      if (!map.has(item.speciesId))
        map.set(item.speciesId, { seenAtMs: item.atMs, caughtAtMs: null });
    return map;
  }, [dex, local]);
  const seenCount = records.size;
  const caughtCount = useMemo(
    () => [...records.values()].filter(record => record.caughtAtMs !== null).length,
    [records],
  );
  const ready = !!dex && dataState === "ready";
  const nameOf = useCallback(
    (id: number) => (records.has(id) ? speciesName(id, locale) : copy.unknownName),
    [records, locale, copy.unknownName],
  );

  const filtered = useMemo(() => {
    if (!ready) return [];
    const text = query.trim().toLocaleLowerCase(locale);
    const digits = /^\d+$/.test(text) ? String(Number(text)) : null;
    return ALL_IDS.filter(id => {
      const record = records.get(id);
      if (filter === "seen" && !record) return false;
      if (filter === "caught" && record?.caughtAtMs == null) return false;
      if (filter === "unseen" && record) return false;
      if (!text) return true;
      if (digits !== null) return String(id).startsWith(digits) || pad(id).startsWith(text);
      // Names of species not met yet stay hidden, so they cannot be searched either.
      return !!record && speciesName(id, locale).toLocaleLowerCase(locale).includes(text);
    });
  }, [ready, query, locale, records, filter]);
  const active = filtered.includes(cursor) ? cursor : (filtered[0] ?? null);
  const seenInView = useMemo(() => filtered.filter(id => records.has(id)), [filtered, records]);

  useEffect(() => {
    if (active !== null) lastCursor = active;
  }, [active]);

  const openDetail = useCallback(
    (id: number) => {
      if (!records.has(id)) return;
      setCursor(id);
      setDetail(id);
    },
    [records],
  );
  const closeDetail = useCallback(() => {
    if (detail !== null) setCursor(detail);
    focusRow.current = true;
    setDetail(null);
  }, [detail]);
  useEffect(() => {
    if (!backRef) return;
    backRef.current =
      detail === null
        ? null
        : () => {
            closeDetail();
            return true;
          };
    return () => {
      backRef.current = null;
    };
  }, [backRef, detail, closeDetail]);

  useLayoutEffect(() => {
    if (detail !== null) {
      detailHeading.current?.focus({ preventScroll: true });
      detailHeading.current?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (active === null) return;
    const row = document.getElementById(`${uid}-${active}`);
    if (!row) return;
    if (focusRow.current) {
      focusRow.current = false;
      row.focus({ preventScroll: true });
    }
    // Scroll the list box only: the page itself stays where the player left it.
    const list = listRef.current;
    if (!list) return;
    const box = list.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top < box.top) list.scrollTop -= box.top - rect.top + 4;
    else if (rect.bottom > box.bottom) list.scrollTop += rect.bottom - box.bottom + 4;
  }, [active, detail, filter, uid]);

  function pageSize() {
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>("li");
    if (!list || !row || !row.offsetHeight) return 8;
    return Math.max(1, Math.floor(list.clientHeight / row.offsetHeight) - 1);
  }
  function move(to: number) {
    if (!filtered.length) return;
    const next = filtered[Math.max(0, Math.min(filtered.length - 1, to))];
    focusRow.current = true;
    setCursor(next);
  }
  function stepDetail(delta: 1 | -1) {
    if (detail === null) return;
    const ids = seenInView.length ? seenInView : [...records.keys()].sort((a, b) => a - b);
    let index = ids.indexOf(detail);
    if (index < 0) index = delta > 0 ? -1 : ids.length;
    const next = ids[index + delta];
    if (next !== undefined) {
      setCursor(next);
      setDetail(next);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target as HTMLElement;
    if (event.key !== "Escape" && target.closest('[role="tablist"]')) return;
    const inField = target.tagName === "INPUT";
    const isRow = target.dataset.dexRow !== undefined;
    const control = !isRow && target.closest("button, a, input") !== null;
    if (detail !== null) {
      if (event.key === "ArrowLeft" || event.key === "PageUp") stepDetail(-1);
      else if (event.key === "ArrowRight" || event.key === "PageDown") stepDetail(1);
      else if (event.key === "Escape" || (event.key === "Backspace" && !control)) closeDetail();
      else return;
      event.preventDefault();
      return;
    }
    if (inField) {
      if (event.key === "Escape" && query) setQuery("");
      else if (event.key === "ArrowDown" || event.key === "Enter") {
        focusRow.current = true;
        if (active !== null) document.getElementById(`${uid}-${active}`)?.focus();
      } else if (event.key === "Escape") onClose();
      else return;
      event.preventDefault();
      return;
    }
    const index = active === null ? 0 : filtered.indexOf(active);
    switch (event.key) {
      case "ArrowDown":
        move(index + 1);
        break;
      case "ArrowUp":
        move(index - 1);
        break;
      case "ArrowRight":
      case "PageDown":
        if (control && event.key === "ArrowRight") return;
        move(index + pageSize());
        break;
      case "ArrowLeft":
      case "PageUp":
        if (control && event.key === "ArrowLeft") return;
        move(index - pageSize());
        break;
      case "Home":
        move(0);
        break;
      case "End":
        move(filtered.length - 1);
        break;
      case "Enter":
        if (control) return;
        if (active !== null) openDetail(active);
        break;
      case "Escape":
        onClose();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  const header = (
    <header className={styles.header}>
      <div className={styles.titleRow}>
        <Heading ref={titleRef} tabIndex={-1}>
          {copy.title}
        </Heading>
        {variant === "field" && (
          <Button size="small" onClick={onClose}>
            <X size={16} aria-hidden="true" />
            {copy.close}
          </Button>
        )}
      </div>
      <dl className={styles.counters}>
        <Panel asChild padding={2}>
          <div>
            <dt>{copy.seen}</dt>
            <dd>{ready ? copy.counter(seenCount, DEX_TOTAL) : "—"}</dd>
          </div>
        </Panel>
        <Panel asChild padding={2}>
          <div>
            <dt>
              <span className={styles.ball} aria-hidden="true" />
              {copy.caught}
            </dt>
            <dd>{ready ? copy.counter(caughtCount, DEX_TOTAL) : "—"}</dd>
          </div>
        </Panel>
      </dl>
    </header>
  );

  let body;
  if (dataState === "failed") body = <Notice tone="danger">{copy.namesFailed}</Notice>;
  else if (!dex && error != null)
    body = (
      <Notice
        tone="danger"
        action={
          <Button disabled={pending || blocked} onClick={() => void fetchDex()}>
            {copy.reload}
          </Button>
        }
      >
        {leagueErrorMessage(error, locale)}
      </Notice>
    );
  else if (!ready)
    body = (
      <Text role="status" tone="muted" className={styles.state}>
        {getLeagueCopy(locale).loading}
      </Text>
    );
  else if (detail !== null)
    body = (
      <DexDetail
        key={detail}
        speciesId={detail}
        locale={locale}
        copy={copy}
        records={records}
        headingRef={detailHeading}
        canStep={seenInView.length > 1 || records.size > 1}
        onBack={closeDetail}
        onStep={stepDetail}
        onOpen={openDetail}
      />
    );
  else {
    const results = (
      <>
        <TextField
          type="search"
          label={copy.search}
          labelHidden
          value={query}
          placeholder={copy.search}
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          onChange={event => setQuery(event.target.value)}
        />
        {seenCount === 0 && <Notice announce={false}>{copy.empty}</Notice>}
        {filtered.length === 0 ? (
          <EmptyState compact title={copy.noMatch} />
        ) : (
          <ScrollArea asChild label={copy.list} className={styles.list} tabIndex={-1}>
            <ol ref={listRef}>
              {filtered.map(id => {
                const record = records.get(id);
                const state = !record ? "unseen" : record.caughtAtMs !== null ? "caught" : "seen";
                const name = nameOf(id);
                return (
                  <li key={id} className={styles.row} data-state={state}>
                    <Button
                      variant="ghost"
                      size="small"
                      full
                      id={`${uid}-${id}`}
                      data-dex-row=""
                      data-cursor={id === active || undefined}
                      tabIndex={id === active ? 0 : -1}
                      aria-current={id === active || undefined}
                      aria-disabled={!record || undefined}
                      aria-label={copy.entryLabel(
                        pad(id),
                        name,
                        state === "caught"
                          ? copy.caughtMark
                          : state === "seen"
                            ? copy.seenMark
                            : copy.unseenMark,
                      )}
                      className={styles.rowButton}
                      onFocus={() => setCursor(id)}
                      onClick={() => {
                        setCursor(id);
                        openDetail(id);
                      }}
                    >
                      <span className={styles.number}>No.{pad(id)}</span>
                      {record ? (
                        <DexSprite speciesId={id} className={styles.icon} />
                      ) : (
                        <span className={styles.icon} />
                      )}
                      <span className={styles.name}>{name}</span>
                      {state === "caught" && <span className={styles.ball} aria-hidden="true" />}
                    </Button>
                  </li>
                );
              })}
            </ol>
          </ScrollArea>
        )}
        {error != null && <Notice tone="danger">{leagueErrorMessage(error, locale)}</Notice>}
      </>
    );
    const labels = {
      all: copy.filterAll,
      seen: copy.filterSeen,
      caught: copy.filterCaught,
      unseen: copy.filterUnseen,
    };
    body = (
      <Tabs
        className={styles.tabs}
        label={copy.filterLabel}
        value={filter}
        onValueChange={value => setFilter(value as Filter)}
        items={FILTERS.map(value => ({
          value,
          label: labels[value],
          content: value === filter ? results : null,
          panelProps: { className: styles.results, tabIndex: -1 },
        }))}
      />
    );
  }

  return (
    <div className={styles.dex} data-variant={variant} data-league-dex="" onKeyDown={onKeyDown}>
      {header}
      {body}
    </div>
  );
}

function DexDetail({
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
