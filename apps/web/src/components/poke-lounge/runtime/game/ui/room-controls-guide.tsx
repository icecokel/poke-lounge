"use client";

import { Button, Grid, Panel, Heading } from "../../../ui-kit";

import { useEffect, useState } from "react";
import {
  createShortcutGuideRows,
  createShortcutGuideTitle,
  type ShortcutGuideInputMode,
} from "./shortcut-guide";
import { getRoomControlsCopy } from "./room-controls-copy";

export function RoomControlsGuide({ locale }: { locale: string }) {
  const copy = getRoomControlsCopy(locale);
  const [mode, setMode] = useState<ShortcutGuideInputMode>("keyboard");

  useEffect(function detectInput() {
    if (navigator.maxTouchPoints > 0 || window.matchMedia("(pointer: coarse)").matches)
      setMode("touch");
  }, []);

  return (
    <section
      className="min-h-0 min-w-0 overflow-auto overscroll-contain px-1 pt-1 pb-2 text-sm leading-6 text-ink"
      id="room-controls-guide"
      data-room-controls-guide="true"
      aria-label={copy.title}
    >
      <p className="mb-2.5 text-ink-muted">{copy.description}</p>
      <div className="mb-3 flex gap-2" role="group" aria-label={copy.title}>
        {(["keyboard", "touch"] as const).map(function renderMode(inputMode) {
          const selected = mode === inputMode;
          return (
            <Button
              key={inputMode}
              type="button"
              variant={selected ? "ready" : "secondary"}
              aria-pressed={selected}
              onClick={function selectMode() {
                setMode(inputMode);
              }}
            >
              {copy[inputMode]}
            </Button>
          );
        })}
      </div>
      <Grid columns="controls" gap={3}>
        {(["world", "battle"] as const).map(function renderContext(context) {
          return (
            <Panel asChild key={context} tone="soft" padding={3}>
              <section>
                <Heading level={3}>{createShortcutGuideTitle(context, mode, locale)}</Heading>
                <dl className="m-0">
                  {createShortcutGuideRows(context, mode, locale).map(function renderRow(row) {
                    return (
                      <div key={row.action} className="mb-2 grid gap-0.5">
                        <dt className="font-bold">{row.action}</dt>
                        <dd className="m-0 [overflow-wrap:anywhere]">{row.keys}</dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
            </Panel>
          );
        })}
      </Grid>
      {mode === "touch" ? <p className="mt-2.5 text-ink-muted">{copy.touchHint}</p> : null}
    </section>
  );
}
