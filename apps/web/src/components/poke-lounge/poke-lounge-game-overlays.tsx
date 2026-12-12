import { BugReport } from "@/components/bug-report";
import { localizeRuntimeText } from "./runtime/game/i18n/runtime-game-localization";
import { Button, ButtonLink, ConfirmDialog, Frame, Heading, Notice, Panel, Text } from "./ui-kit";
import { HydrationConflictDialog } from "./ui/hydration-conflict-dialog";
import type { PokeLoungeCopy } from "./poke-lounge-copy";
import type { PokeLoungeErrorCode } from "./poke-lounge-error-codes";
import type { PokeLoungeRoomLeaveRequestDetail } from "./runtime/game/ui/poke-lounge-ui-events";

const stateScreenClassName =
  "absolute inset-x-0 top-[var(--poke-lounge-mobile-letterbox-top,0px)] bottom-[var(--poke-lounge-mobile-letterbox-bottom,0px)] z-90 grid overflow-auto px-[max(20px,env(safe-area-inset-right,0px))] py-[max(24px,env(safe-area-inset-top,0px))] text-center [overflow-wrap:anywhere]";
const cardClassName = "m-auto grid w-full max-w-[440px] gap-4 p-5";
const resultActionsClassName = "grid gap-3 min-[390px]:grid-cols-2";

export type PokeLoungeStateHydrationStatus =
  "pending" | "ready" | "local-ready" | "conflict" | "unavailable";

export function PokeLoungeHydrationScreens({
  copy,
  message,
  status,
  onRetry,
}: {
  copy: PokeLoungeCopy;
  message: string;
  status: PokeLoungeStateHydrationStatus;
  onRetry(): void;
}) {
  if (status === "pending") {
    return (
      <section
        className={stateScreenClassName + " place-items-center bg-ink text-paper"}
        role="status"
        aria-live="polite"
        data-testid="poke-lounge-state-hydration-loading"
      >
        <p className="text-sm font-semibold tracking-wide">{copy.hydrationLoading}</p>
      </section>
    );
  }
  if (status !== "unavailable") return null;

  return (
    <section
      className={stateScreenClassName + " bg-canvas text-ink"}
      data-testid="poke-lounge-state-hydration-error"
    >
      <Frame className={cardClassName}>
        <Notice tone="warning" aria-live="polite">
          {message}
        </Notice>
        <Button variant="primary" onClick={onRetry} data-testid="poke-lounge-state-hydration-retry">
          {copy.hydrationRetry}
        </Button>
      </Frame>
    </section>
  );
}

export function PokeLoungeStartupErrorScreen({
  copy,
  errorCode,
  onRetry,
  onLobby,
}: {
  copy: PokeLoungeCopy;
  errorCode: PokeLoungeErrorCode;
  onRetry(): void;
  onLobby(): void;
}) {
  return (
    <section
      className={stateScreenClassName + " bg-canvas text-ink"}
      role="alert"
      data-testid="poke-lounge-startup-error"
    >
      <Frame className={cardClassName}>
        <Text tone="muted" size="small">
          Poke Lounge
        </Text>
        <Heading>{copy.startup.title}</Heading>
        <Notice tone="danger" announce={false}>
          {copy.startup.description}
        </Notice>
        <p className="m-0 text-xs font-black tabular-nums" data-testid="poke-lounge-error-code">
          {copy.startup.errorCodeLabel}: {errorCode}
        </p>
        <div className={resultActionsClassName}>
          <Button variant="primary" onClick={onRetry} data-testid="poke-lounge-startup-retry">
            {copy.startup.retry}
          </Button>
          <Button onClick={onLobby}>{copy.resultLobby}</Button>
        </div>
        <BugReport
          source="startup-error"
          locale={copy.locale}
          userCode={errorCode}
          errorText={copy.startup.description}
        />
      </Frame>
    </section>
  );
}

export function PokeLoungeNoticeBanner({
  copy,
  message,
  tone,
  onClose,
}: {
  copy: PokeLoungeCopy;
  message: string;
  tone: "info" | "success" | "warning" | "error";
  onClose(): void;
}) {
  return (
    <aside
      className="absolute top-[max(14px,env(safe-area-inset-top,0px))] left-1/2 z-70 w-[min(440px,calc(100vw-28px))] -translate-x-1/2"
      data-tone={tone}
      role={tone === "error" ? "alert" : "status"}
      data-poke-lounge-notice="true"
    >
      <Notice
        tone={tone === "error" ? "danger" : tone}
        announce={false}
        className="border-2 border-ink shadow-[var(--pl-kit-lift)] [overflow-wrap:anywhere]"
        action={
          <Button size="small" className="max-w-[40%]" onClick={onClose}>
            {copy.noticeConfirm}
          </Button>
        }
      >
        {localizeRuntimeText(message, copy.locale)}
      </Notice>
    </aside>
  );
}

export function PokeLoungeResultPanel({
  copy,
  playTime,
  returnsToRoomEntry,
  score,
  onLobby,
  onRetry,
}: {
  copy: PokeLoungeCopy;
  playTime: number;
  returnsToRoomEntry: boolean;
  score: number;
  onLobby(): void;
  onRetry(): void;
}) {
  return (
    <section
      className={stateScreenClassName + " bg-canvas text-ink"}
      data-poke-lounge-ui="heartgold"
      data-testid="poke-lounge-result-panel"
    >
      <Frame className={cardClassName}>
        <Heading>{copy.resultEyebrow}</Heading>
        <Panel tone="gold" padding={4}>
          <strong className="block text-4xl tabular-nums" data-testid="poke-lounge-result-score">
            {score}
          </strong>
          <Text>{copy.resultPlayTime(playTime)}</Text>
        </Panel>
        <Text tone="muted">{copy.resultUnranked}</Text>
        <Text>{copy.resultStarPrompt}</Text>
        <ButtonLink
          href="https://github.com/icecokel/poke-lounge"
          data-testid="poke-lounge-result-github"
        >
          {copy.resultStar}
        </ButtonLink>
        <div className={resultActionsClassName}>
          <Button variant="primary" onClick={onRetry} data-testid="poke-lounge-result-retry">
            {returnsToRoomEntry ? copy.resultRoomEntry : copy.resultRetry}
          </Button>
          <Button onClick={onLobby} data-testid="poke-lounge-result-lobby">
            {copy.resultLobby}
          </Button>
        </div>
      </Frame>
    </section>
  );
}

export function PokeLoungeDecisionDialogs({
  copy,
  exitOpen,
  hydrationConflictOpen,
  leaveRequest,
  onDeferHydration,
  onExitConfirm,
  onExitOpenChange,
  onHydrationOpenChange,
  onLeaveOpenChange,
  onUseLocalHydration,
  onUseServerHydration,
}: {
  copy: PokeLoungeCopy;
  exitOpen: boolean;
  hydrationConflictOpen: boolean;
  leaveRequest: PokeLoungeRoomLeaveRequestDetail | null;
  onDeferHydration(): void;
  onExitConfirm(): void;
  onExitOpenChange(open: boolean): void;
  onHydrationOpenChange(open: boolean): void;
  onLeaveOpenChange(open: boolean): void;
  onUseLocalHydration(): void;
  onUseServerHydration(): void;
}) {
  return (
    <>
      <HydrationConflictDialog
        copy={copy}
        hydrationConflictOpen={hydrationConflictOpen}
        onHydrationOpenChange={onHydrationOpenChange}
        onDeferHydration={onDeferHydration}
        onUseLocalHydration={onUseLocalHydration}
        onUseServerHydration={onUseServerHydration}
      />
      <ConfirmDialog
        open={exitOpen}
        onOpenChange={onExitOpenChange}
        placement="bottom"
        danger
        data-poke-lounge-game-exit-dialog="true"
        title={copy.exitTitle}
        description={copy.exitDescription}
        cancelLabel={copy.exitContinue}
        confirmLabel={copy.exitConfirm}
        confirmAttributes={{ "data-poke-lounge-game-exit-confirm": "true" }}
        onConfirm={onExitConfirm}
      />
      <ConfirmDialog
        open={Boolean(leaveRequest)}
        onOpenChange={onLeaveOpenChange}
        placement="bottom"
        danger
        data-poke-lounge-leave-dialog="true"
        title={leaveRequest?.title ?? copy.leaveTitle}
        description={leaveRequest?.description ?? copy.leaveDescription}
        cancelLabel={copy.leaveContinue}
        confirmLabel={copy.leaveConfirm}
        onConfirm={() => leaveRequest?.confirm()}
      />
    </>
  );
}
