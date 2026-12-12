import { useEffect, useId, useState } from "react";
import type { PokeLoungeCopy } from "../../../poke-lounge-copy";
import { Button, Panel, Heading, Text } from "../../../ui-kit";
import type { PokeLoungeRuntimeState } from "../game-page-state";
import { checkServerRoomResume, clearStoredServerRoomResume } from "../network/server-room";
import { useServerReturn } from "./use-server-return";

type RoomResume = NonNullable<Extract<PokeLoungeRuntimeState, { screen: "room" }>["roomResume"]>;

export function RoomResumePanel({
  copy,
  roomResume,
}: {
  copy: PokeLoungeCopy;
  roomResume: RoomResume;
}) {
  const [status, setStatus] = useState<"checking" | "available" | "unavailable" | "failed">(
    "checking",
  );
  const [request, setRequest] = useState(0);
  const [continuing, setContinuing] = useState(false);
  const descriptionId = useId();
  const text = copy.roomEntry;

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    let active = true;
    setStatus("checking");
    void checkServerRoomResume(roomResume.resume, roomResume.accountId, controller.signal)
      .then(available => {
        if (!active) return;
        if (!available) clearStoredServerRoomResume(roomResume.accountId, roomResume.resume.runId);
        setStatus(available ? "available" : "unavailable");
        if (available && continuing) roomResume.onResume();
      })
      .catch(() => {
        if (active) setStatus("failed");
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [roomResume, request, continuing]);
  // Check again by itself once the server is back; entering the game stays the player's choice.
  useServerReturn(status === "failed", () => setRequest(value => value + 1));

  return (
    <Panel asChild padding={4}>
      <section className="grid gap-3" data-room-resume-panel>
        <Heading>{text.resumeTitle}</Heading>
        <Text tone="muted" id={descriptionId} role="status">
          {status === "checking"
            ? text.resumeChecking
            : status === "unavailable"
              ? text.resumeUnavailable
              : status === "failed"
                ? text.resumeCheckFailed
                : text.resumeDescription}
        </Text>
        <div className="grid gap-3 sm:grid-cols-2">
          {status === "available" ? (
            <Button
              variant="primary"
              aria-describedby={descriptionId}
              onClick={() => {
                setContinuing(true);
                setRequest(value => value + 1);
              }}
            >
              {text.resumeAction}
            </Button>
          ) : status === "failed" ? (
            <Button size="small" onClick={() => setRequest(value => value + 1)}>
              {copy.startup.retry}
            </Button>
          ) : null}
          <Button size="small" onClick={roomResume.onDiscard}>
            {text.resumeDiscard}
          </Button>
        </div>
      </section>
    </Panel>
  );
}
