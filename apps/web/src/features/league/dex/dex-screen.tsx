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
import { X } from "lucide-react";
import {
  Button,
  EmptyState,
  Heading,
  Notice,
  Panel,
  ScrollArea,
  Tabs,
  Text,
  TextField,
} from "@/components/poke-lounge/ui-kit";
import { useBackEntry } from "@/components/poke-lounge/use-back-entry";
import { getRuntimePokemonData } from "@/components/poke-lounge/runtime/game/data/game-data-json";
import { LeagueApiError } from "../api/core";
import { DEX_TOTAL, type DexView } from "../api/dex";
import type { LeagueLocale } from "../contract";
import { speciesName } from "../battle/lead-picker";
import { getLeagueCopy } from "../shell/copy";
import { loadLeagueGameData } from "../shell/game-data";
import { leagueErrorMessage, useRateLimitCooldown } from "../shell/league-errors";
import { loadLeagueDex, peekLeagueDex } from "./cache";
import { getDexCopy } from "./copy";
import { DexDetail } from "./dex-detail";
import { DexSprite, pad, type DexRecord } from "./dex-entry";
import { flushLeagueDexSeen, pendingLeagueDexSeen } from "./seen-reporter";
import styles from "./dex.module.css";

type Filter = "all" | "seen" | "caught" | "unseen";
const FILTERS: readonly Filter[] = ["all", "seen", "caught", "unseen"];
const ALL_IDS = Array.from({ length: DEX_TOTAL }, (_, index) => index + 1);

// Where the cursor was when the dex last closed, so it reopens on the same entry.
let lastCursor = 1;

function mustLeave(error: unknown): error is LeagueApiError {
  return error instanceof LeagueApiError && error.status === 401;
}

export function LeagueDex({
  locale,
  variant,
  owned,
  onClose,
  onLeave,
  backRef,
}: {
  locale: LeagueLocale;
  variant: "page" | "field";
  /** Species with the trainer now: caught here even before the server lists an evolution. */
  owned?: readonly number[];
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
  const [caughtHere] = useState(() => ({ speciesIds: owned ?? [], atMs: Date.now() }));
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
    for (const id of caughtHere.speciesIds) {
      const record = map.get(id);
      if (record?.caughtAtMs == null)
        map.set(id, { seenAtMs: record?.seenAtMs ?? caughtHere.atMs, caughtAtMs: caughtHere.atMs });
    }
    return map;
  }, [dex, local, caughtHere]);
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
      // Three digits are a whole dex number: "025" must not also find 250 to 259.
      if (digits !== null)
        return text.length >= 3
          ? id === Number(text)
          : String(id).startsWith(digits) || pad(id).startsWith(text);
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
  useBackEntry(detail !== null, closeDetail);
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
