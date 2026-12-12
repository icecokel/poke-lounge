"use client";

import { useId, useState } from "react";
import { Button, Notice, Overlay, Inline } from "./poke-lounge/ui-kit";
import { captureClientDiagnosticSnapshot } from "@/lib/client-diagnostics";
import { getApiBaseUrl } from "@/lib/constants";

const MAX_LENGTH = 500;
// Same key as the usage visitor, so a report can be matched to that browser's sessions.
const VISITOR_STORAGE_KEY = "poke-lounge:usage-visitor:v1";
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COPY = {
  ko: {
    open: "이 문제 알리기",
    title: "문제 알리기",
    description:
      "어떤 상황이었는지 적어 주세요. 오류 코드와 직전 조작 기록이 함께 전송되어 원인을 찾는 데 쓰입니다.",
    label: "무슨 일이 있었나요?",
    placeholder: "예: 전투가 끝나고 필드로 돌아오다가 멈췄어요.",
    send: "보내기",
    sending: "보내는 중…",
    cancel: "닫기",
    sent: "보냈습니다. 알려 주셔서 고맙습니다.",
    failed: "보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
  },
  en: {
    open: "Report this problem",
    title: "Report a problem",
    description:
      "Tell us what happened. The error code and your recent actions are sent along to help find the cause.",
    label: "What happened?",
    placeholder: "e.g. The game froze when I came back to the field after a battle.",
    send: "Send",
    sending: "Sending…",
    cancel: "Close",
    sent: "Sent. Thank you for letting us know.",
    failed: "Could not send. Please try again in a moment.",
  },
  ja: {
    open: "この問題を報告",
    title: "問題を報告",
    description:
      "どんな状況だったか教えてください。エラーコードと直前の操作記録が一緒に送信され、原因の調査に使われます。",
    label: "何が起きましたか？",
    placeholder: "例：バトルが終わってフィールドに戻るときに止まりました。",
    send: "送信",
    sending: "送信中…",
    cancel: "閉じる",
    sent: "送信しました。ご報告ありがとうございます。",
    failed: "送信できませんでした。しばらくしてからもう一度お試しください。",
  },
} as const;

function copyFor(locale: string) {
  return locale.startsWith("ja") ? COPY.ja : locale.startsWith("en") ? COPY.en : COPY.ko;
}

function visitorId(): string | undefined {
  try {
    const stored = window.localStorage.getItem(VISITOR_STORAGE_KEY);
    return stored && UUID_V4.test(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A link on an error screen that lets the player describe what happened. The message goes to
 * the server with the error shown and the browser's recent actions.
 */
export function BugReport({
  source,
  locale,
  userCode,
  errorText,
  className,
}: {
  /** Which error screen this is, e.g. "room-error" or "league-error". */
  source: string;
  locale: string;
  userCode?: string;
  errorText?: string;
  className?: string;
}) {
  const copy = copyFor(locale);
  const fieldId = useId();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  // One id per written report, so a retry after a lost response is not stored twice.
  const [reportId, setReportId] = useState(() => crypto.randomUUID());

  const send = async () => {
    const text = message.trim();
    if (!text || state === "sending") return;
    setState("sending");
    try {
      const release = process.env.NEXT_PUBLIC_RELEASE_SHA ?? "";
      const snapshot = captureClientDiagnosticSnapshot();
      const response = await fetch(`${getApiBaseUrl()}/diagnostics/bug-reports`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "omit",
        body: JSON.stringify({
          reportId,
          message: text,
          source,
          userCode: userCode && /^[A-Za-z0-9._-]{1,16}$/.test(userCode) ? userCode : undefined,
          errorText: errorText?.slice(0, 300) || undefined,
          visitorId: visitorId(),
          release: /^[a-f0-9]{40}$/i.test(release) ? release : undefined,
          locale: /^[a-z]{2}(-[A-Z]{2})?$/.test(locale) ? locale : undefined,
          context: {
            path: window.location.pathname,
            ...snapshot.context,
            environment: snapshot.environment,
            breadcrumbs: snapshot.breadcrumbs,
          },
        }),
      });
      if (!response.ok) throw new Error(String(response.status));
      setState("sent");
      setMessage("");
      setReportId(crypto.randomUUID());
    } catch {
      setState("failed");
    }
  };

  return (
    <Overlay
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (next && state === "sent") setState("idle");
      }}
      trigger={
        <Button
          variant="link"
          size="small"
          className={className ?? "justify-self-center"}
          data-testid="bug-report-open"
        >
          {copy.open}
        </Button>
      }
      title={copy.title}
      description={copy.description}
      closeLabel={copy.cancel}
    >
      {state === "sent" ? (
        <Notice tone="success">{copy.sent}</Notice>
      ) : (
        <form
          className="grid gap-2"
          onSubmit={event => {
            event.preventDefault();
            void send();
          }}
        >
          <label htmlFor={fieldId} className="text-sm font-semibold">
            {copy.label}
          </label>
          <textarea
            id={fieldId}
            className="min-h-28 w-full rounded-lg border-2 border-ink bg-paper p-3 text-base text-ink focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
            maxLength={MAX_LENGTH}
            placeholder={copy.placeholder}
            value={message}
            onChange={event => setMessage(event.target.value)}
            disabled={state === "sending"}
            required
          />
          <p className="text-ink-muted m-0 text-right text-xs tabular-nums">
            {message.length}/{MAX_LENGTH}
          </p>
          {state === "failed" ? <Notice tone="danger">{copy.failed}</Notice> : null}
          <Inline justify="end">
            <Button type="button" onClick={() => setOpen(false)}>
              {copy.cancel}
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={!message.trim() || state === "sending"}
            >
              {state === "sending" ? copy.sending : copy.send}
            </Button>
          </Inline>
        </form>
      )}
      {state === "sent" ? (
        <Inline justify="end">
          <Button type="button" onClick={() => setOpen(false)}>
            {copy.cancel}
          </Button>
        </Inline>
      ) : null}
    </Overlay>
  );
}
