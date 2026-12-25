"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ActionBar, Button, Heading, Overlay, ScrollArea, Text } from "../../../ui-kit";
import styles from "./room-game-guide.module.css";
import { resolvePokeLoungeLocale } from "../../../poke-lounge-copy";
import { RoomControlsGuide } from "./room-controls-guide";
import { getRoomGameGuideCopy } from "./room-game-guide-copy";
import enBattle from "./room-game-guide-images/en-US-battle.webp";
import enLobby from "./room-game-guide-images/en-US-lobby.webp";
import enStarter from "./room-game-guide-images/en-US-starter-selection.webp";
import enWorld from "./room-game-guide-images/en-US-world.webp";
import jaBattle from "./room-game-guide-images/ja-JP-battle.webp";
import jaLobby from "./room-game-guide-images/ja-JP-lobby.webp";
import jaStarter from "./room-game-guide-images/ja-JP-starter-selection.webp";
import jaWorld from "./room-game-guide-images/ja-JP-world.webp";

// Percentages keep the spotlight aligned when the preview scales.
const SCENES = [
  { image: "lobby", width: 464, height: 713, area: [3, 88, 94, 7] },
  { image: "starter-selection", width: 480, height: 824, area: [3, 14, 94, 65] },
  { image: "world", width: 480, height: 823, area: [7, 58, 34, 20] },
  { image: "world", width: 480, height: 823, area: [40, 58, 53, 20] },
  { image: "battle", width: 480, height: 823, area: [10, 58, 80, 25] },
  { image: "battle", width: 480, height: 823, area: [3, 84, 94, 14] },
] as const;

const LOCALIZED_PREVIEWS = {
  "en-US": { lobby: enLobby, "starter-selection": enStarter, world: enWorld, battle: enBattle },
  "ja-JP": { lobby: jaLobby, "starter-selection": jaStarter, world: jaWorld, battle: jaBattle },
};

const LOCALIZED_AREAS = [
  [3, 88, 94, 7],
  [5, 23, 90, 47],
  [8, 75, 31, 19],
  [40, 75, 52, 19],
  [10, 75, 80, 14],
  [4, 89, 92, 9],
] as const;

export function RoomGameGuide({
  locale,
  id,
  onClose,
}: {
  locale: string;
  id: string;
  onClose(): void;
}) {
  const copy = getRoomGameGuideCopy(locale);
  const [step, setStep] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  const scene = SCENES[step];
  const resolvedLocale = resolvePokeLoungeLocale(locale);
  const localized =
    resolvedLocale === "ko-KR" ? null : LOCALIZED_PREVIEWS[resolvedLocale][scene.image];
  const width = localized?.width ?? scene.width;
  const height = localized?.height ?? scene.height;
  const area = localized ? LOCALIZED_AREAS[step] : scene.area;
  const current = copy.steps[step];
  const last = step === SCENES.length - 1;
  const advance = () => (last ? onClose() : setStep(step + 1));

  useEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [step]);

  return (
    <Overlay
      open
      id={id}
      title={copy.title}
      description={copy.description}
      closeLabel={copy.close}
      className={styles.guide}
      bodyClassName={styles.body}
      onOpenChange={open => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={event => event.stopPropagation()}
      onKeyUp={event => event.stopPropagation()}
    >
      <nav className={styles.steps} aria-label={copy.title}>
        {copy.steps.map((item, index) => (
          <Button
            key={item.title}
            type="button"
            aria-label={`${index + 1}. ${item.title}`}
            aria-current={index === step ? "step" : undefined}
            onClick={() => setStep(index)}
            variant={index === step ? "ready" : "secondary"}
          >
            {String(index + 1).padStart(2, "0")}
          </Button>
        ))}
      </nav>
      <ScrollArea label={copy.preview} ref={content} className={styles.content}>
        <figure className="m-0 grid min-w-0 justify-items-center gap-2">
          <div
            className={styles.preview}
            style={
              {
                "--guide-ratio": width / height,
                aspectRatio: `${width}/${height}`,
              } as CSSProperties
            }
          >
            <Image
              key={scene.image}
              loading="eager"
              src={localized ?? `/assets/poke-lounge/guide/${scene.image}.webp`}
              alt={copy.preview}
              width={width}
              height={height}
              className="block h-full w-full"
              unoptimized
            />
            <button
              type="button"
              aria-label={`${current.target} · ${last ? copy.done : copy.next}`}
              className={styles.target}
              style={{
                left: `${area[0]}%`,
                top: `${area[1]}%`,
                width: `${area[2]}%`,
                height: `${area[3]}%`,
              }}
              onClick={advance}
            >
              <span
                aria-hidden="true"
                className="absolute -top-3 -left-2 grid size-6 place-items-center rounded-full border-2 border-ink bg-gold text-xs font-extrabold text-ink"
              >
                {step + 1}
              </span>
            </button>
          </div>
          <figcaption className="text-[11px] text-ink-muted">{copy.preview}</figcaption>
        </figure>
        <div className="min-w-0">
          <div aria-live="polite" aria-atomic="true">
            <p className="mb-1 text-xs font-bold text-ink-muted">
              {String(step + 1).padStart(2, "0")} / {String(SCENES.length).padStart(2, "0")}
            </p>
            <Heading>{current.title}</Heading>
            <Text>{current.body}</Text>
          </div>

          {last ? (
            <Button
              variant="ghost"
              className="mt-2 w-full min-h-11 text-ink"
              onClick={() => setStep(0)}
            >
              {copy.replay}
            </Button>
          ) : null}
          <details className="mt-4 border-t border-line pt-2">
            <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold focus-visible:outline-3 focus-visible:outline-focus">
              {copy.controls}
            </summary>
            <RoomControlsGuide locale={locale} />
          </details>
        </div>
      </ScrollArea>
      <ActionBar className={styles.actions}>
        <Button disabled={step === 0} onClick={() => setStep(step - 1)}>
          <ChevronLeft size={18} aria-hidden />
          {copy.previous}
        </Button>
        <Button variant="primary" onClick={advance}>
          {last ? copy.done : copy.next}
          <ChevronRight size={18} aria-hidden />
        </Button>
      </ActionBar>
    </Overlay>
  );
}
