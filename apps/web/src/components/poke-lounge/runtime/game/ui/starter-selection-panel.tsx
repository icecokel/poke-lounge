"use client";

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
  type ReactNode,
} from "react";
import {
  ActionBar,
  Badge,
  Button,
  EmptyState,
  Frame,
  Heading,
  Notice,
  SectionHeader,
} from "../../../ui-kit";
import { Check, ChevronRight } from "lucide-react";
import type { PokeLoungeCopy } from "../../../poke-lounge-copy";
import type { StarterPokemon } from "../../types";
import { localizePokemonName } from "../i18n/runtime-game-localization";
import { getStarterSelectionCopy, getStarterTypeLabel } from "./starter-selection-copy";
import { MobilePokemonThumbnail } from "../../../mobile/mobile-selection-cards";
import styles from "./starter-selection-layout.module.css";

export function StarterSelectionPanel({
  copy,
  starters,
  selected,
  confirming,
  disabled = false,
  error,
  confirmLabel,
  level,
  gridRef,
  headerAction,
  onChoose,
  onConfirm,
  onNavigate,
}: {
  copy: PokeLoungeCopy;
  starters: StarterPokemon[];
  selected: StarterPokemon | null;
  confirming: boolean;
  disabled?: boolean;
  error: string;
  confirmLabel: string;
  level?: number;
  gridRef?: RefObject<HTMLDivElement | null>;
  headerAction?: ReactNode;
  onChoose(starter: StarterPokemon): void;
  onConfirm(): void;
  onNavigate?(event: KeyboardEvent<HTMLButtonElement>, index: number): void;
}) {
  const id = useId();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const text = getStarterSelectionCopy(copy.locale);
  useLayoutEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <Frame
      className={styles.panel}
      role="region"
      data-starter-panel="true"
      aria-labelledby={`${id}-title`}
    >
      <header className={styles.header}>
        <div>
          <p className="mb-[3px] text-[0.625rem] font-extrabold tracking-[0.12em] text-butter">
            POKE LOUNGE
          </p>
          <Heading
            level={1}
            ref={titleRef}
            tabIndex={-1}
            id={`${id}-title`}
            className="text-xl leading-[1.35] font-black [overflow-wrap:anywhere] focus:outline-none"
          >
            {copy.game.starterTitle}
          </Heading>
        </div>
        {headerAction ?? <span className={styles.ball} aria-hidden="true" />}
      </header>

      <section className={styles.roster} aria-labelledby={`${id}-roster`}>
        <SectionHeader
          title={text.roster}
          headingId={`${id}-roster`}
          action={<Badge data-starter-count="true">{text.count(starters.length)}</Badge>}
        />
        <div
          ref={gridRef}
          className={`${styles.options} grid min-h-0 min-w-0 flex-1 grid-cols-3 gap-2 overflow-y-auto overscroll-contain p-1 [scroll-padding:4px]`}
          data-starter-options="true"
          role="group"
          aria-label={copy.game.starterOptionsLabel}
        >
          {starters.map((starter, index) => (
            <Button
              key={starter.id}
              type="button"
              className={`group ${styles.card}`}
              aria-pressed={starter.id === selected?.id}
              aria-label={
                starter.hidden
                  ? text.mysteryLabel
                  : `${localizePokemonName(starter.displayName, copy.locale)} · ${getStarterTypeLabel(starter.type, copy.locale)}`
              }
              data-starter-card={starter.id}
              data-starter-type={starter.hidden ? undefined : starter.type}
              disabled={confirming}
              onClick={() => onChoose(starter)}
              onKeyDown={event => onNavigate?.(event, index)}
            >
              <span
                className="invisible absolute top-[3px] right-[3px] grid size-[17px] place-items-center rounded-full bg-forest text-paper group-aria-pressed:visible [&_svg]:size-3"
                aria-hidden="true"
              >
                <Check size={14} strokeWidth={3} />
              </span>
              <StarterSprite key={starter.assetPath} starter={starter} copy={copy} />
              {level !== undefined ? (
                <small className="text-[0.6875rem] leading-[1.3]">Lv.{level}</small>
              ) : null}
              <strong className="text-center text-sm leading-[1.35] font-black [overflow-wrap:anywhere]">
                {getStarterName(starter, copy.locale)}
              </strong>
              <Badge className={styles.type} data-type={starter.hidden ? undefined : starter.type}>
                {starter.hidden ? "?" : getStarterTypeLabel(starter.type, copy.locale)}
              </Badge>
            </Button>
          ))}
          {!starters.length ? (
            <EmptyState
              className="col-span-full self-center"
              compact
              role="status"
              title={copy.game.starterUnavailable}
            />
          ) : null}
        </div>
      </section>

      <aside
        className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3 border-t-2 border-line px-3 pt-2"
        data-starter-preview="true"
        data-selected-starter={selected?.id}
        aria-label={copy.game.starterPreviewLabel}
      >
        {selected ? (
          <>
            <div
              className="relative grid h-16 min-h-16 place-items-center rounded-lg border-2 border-line bg-soft"
              aria-hidden="true"
            >
              <StarterSprite key={selected.assetPath} starter={selected} copy={copy} preview />
            </div>
            <div
              className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 [&_.starter-eyebrow]:col-span-full"
              aria-live="polite"
              aria-atomic="true"
            >
              <p className="starter-eyebrow text-xs font-extrabold text-ink-muted">
                {text.selected}
              </p>
              <strong className="min-w-0 text-lg leading-[1.3] font-black [overflow-wrap:anywhere]">
                {getStarterName(selected, copy.locale)}
              </strong>
              <Badge
                className={styles.type}
                data-type={selected.hidden ? undefined : selected.type}
              >
                {selected.hidden ? "?" : getStarterTypeLabel(selected.type, copy.locale)}
              </Badge>
            </div>
          </>
        ) : (
          <p>{copy.game.starterUnavailable}</p>
        )}
      </aside>

      <ActionBar className={styles.actions} data-starter-footer="true">
        {error ? <Notice tone="danger">{error}</Notice> : null}
        <Button
          variant="primary"
          full
          size="touch"
          type="button"
          data-starter-confirm="true"
          disabled={!selected || confirming || disabled}
          onClick={onConfirm}
        >
          <span>{confirming ? text.starting : confirmLabel}</span>
          <ChevronRight size={24} aria-hidden="true" />
        </Button>
      </ActionBar>
    </Frame>
  );
}

function getStarterName(starter: StarterPokemon, locale: string): string {
  return starter.hidden
    ? getStarterSelectionCopy(locale).mystery
    : localizePokemonName(starter.displayName, locale);
}

function StarterSprite({
  starter,
  copy,
  preview = false,
}: {
  starter: StarterPokemon;
  copy: PokeLoungeCopy;
  preview?: boolean;
}) {
  const [missing, setMissing] = useState(false);
  const name = getStarterName(starter, copy.locale);
  // Never load the hidden candidate's sprite; its URL would reveal the species.
  if (!starter.hidden && starter.sprite) {
    return (
      <span role="img" aria-label={name}>
        <MobilePokemonThumbnail sprite={starter.sprite} />
      </span>
    );
  }
  return (
    <span
      className="grid size-[var(--sprite-size)] shrink-0 place-items-center [--sprite-size:56px] data-[preview=true]:[--sprite-size:64px]"
      data-preview={preview || undefined}
    >
      {starter.hidden ? (
        <span
          className="grid size-4/5 place-items-center rounded-full border-2 border-dashed border-forest bg-soft text-[1.75rem] text-forest"
          role="img"
          aria-label={getStarterSelectionCopy(copy.locale).mysteryLabel}
          data-starter-mystery="true"
        >
          ?
        </span>
      ) : missing ? (
        <span
          className="grid size-4/5 place-items-center rounded-full border-2 border-dashed border-forest bg-soft text-[1.75rem] text-forest"
          role="img"
          aria-label={`${name} · ${getStarterSelectionCopy(copy.locale).missingImage}`}
          data-starter-image-fallback="true"
        >
          ?
        </span>
      ) : (
        <span
          className="block size-[var(--sprite-size)] bg-[length:calc(var(--sprite-size)*2)_var(--sprite-size)] bg-left-top bg-no-repeat [image-rendering:pixelated] data-[preview=true]:motion-safe:animate-[poke-lounge-starter-idle_1s_steps(2)_infinite]"
          role="img"
          aria-label={name}
          data-starter-sprite="true"
          data-preview={preview || undefined}
          data-asset-path={starter.assetPath}
          style={{ backgroundImage: `url("${starter.assetPath}")` }}
        />
      )}
      {/* Two square animation frames are stored side-by-side. Keep the square
          viewport rather than stretching the entire image across the card. */}
      {starter.hidden ? null : (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="hidden"
          src={starter.assetPath}
          alt=""
          aria-hidden="true"
          onError={() => setMissing(true)}
        />
      )}
    </span>
  );
}
