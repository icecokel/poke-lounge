"use client";

import { useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button, ConfirmDialog, IconButton } from "../ui-kit";
import type { PokeLoungeLocale } from "../poke-lounge-copy";

const messages = {
  "ko-KR": {
    label: "새로고침",
    title: "화면을 새로 불러올까요?",
    description:
      "페이지 전체를 다시 불러옵니다. 저장 데이터는 삭제하지 않지만 진행 중인 야생전과 선택 화면은 유지되지 않을 수 있습니다. 방에 다시 연결되는 동안에도 대회 시간은 계속 흐릅니다.",
    cancel: "계속 플레이",
    confirm: "새로고침",
  },
  "en-US": {
    label: "Reload",
    title: "Reload this page?",
    description:
      "This reloads the entire page without deleting saved data. A wild battle or unfinished selection may not be preserved. Tournament timers continue while reconnecting to the room.",
    cancel: "Keep playing",
    confirm: "Reload",
  },
  "ja-JP": {
    label: "再読み込み",
    title: "画面を再読み込みしますか？",
    description:
      "保存データは削除せず、ページ全体を再読み込みします。進行中の野生バトルや選択は保持されない場合があります。部屋へ再接続する間も大会の時間は進みます。",
    cancel: "プレイを続ける",
    confirm: "再読み込み",
  },
} satisfies Record<
  PokeLoungeLocale,
  { label: string; title: string; description: string; cancel: string; confirm: string }
>;

/** Reload the document, not the client router. Never clear storage or submit a leave command. */
export function PageReloadButton({
  locale,
  disabled = false,
  confirmBeforeReload = false,
  iconOnly = false,
  className,
}: {
  locale: PokeLoungeLocale;
  disabled?: boolean;
  confirmBeforeReload?: boolean;
  iconOnly?: boolean;
  /** Replaces the default face, e.g. with the site bar's icon button. */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const submitted = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const text = messages[locale];
  const reload = () => {
    if (submitted.current) return;
    submitted.current = true;
    setPending(true);
    window.location.reload();
  };
  const triggerProps = {
    ref: trigger,
    disabled: disabled || pending,
    "data-poke-lounge-page-reload": true,
    onClick: () => (confirmBeforeReload ? setOpen(true) : reload()),
  };
  const icon = <RefreshCw className="size-4" aria-hidden="true" />;
  return (
    <>
      {iconOnly ? (
        <IconButton bar icon={icon} label={text.label} className={className} {...triggerProps} />
      ) : (
        <Button
          {...triggerProps}
          size={confirmBeforeReload ? "large" : "regular"}
          className={className}
        >
          {icon}
          {text.label}
        </Button>
      )}
      {confirmBeforeReload ? (
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          data-poke-lounge-reload-confirm
          title={text.title}
          description={text.description}
          cancelLabel={text.cancel}
          confirmLabel={text.confirm}
          onConfirm={reload}
          pending={pending}
          onCloseAutoFocus={event => {
            event.preventDefault();
            trigger.current?.focus({ preventScroll: true });
          }}
        />
      ) : null}
    </>
  );
}
