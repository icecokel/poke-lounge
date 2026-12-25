"use client";

import { useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Alert from "@radix-ui/react-alert-dialog";
import { X } from "lucide-react";
import { Button, IconButton } from "./controls";
import { Inline, Stack } from "./layout";
import theme from "./theme.module.css";
import s from "./feedback.module.css";

type DialogProps = {
  trigger?: ReactElement;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  placement?: "center" | "bottom" | "fullscreen";
  container?: ComponentProps<typeof Dialog.Portal>["container"];
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
};
type Content<T> = Omit<T, keyof DialogProps | "asChild">;
const classes = (extra?: string) => [theme.scope, s.overlay, extra].filter(Boolean).join(" ");

export function Overlay({
  trigger,
  title,
  description,
  children,
  closeLabel,
  closeAction,
  bodyClassName,
  placement = "center",
  container,
  open,
  defaultOpen,
  onOpenChange,
  className,
  ...props
}: DialogProps &
  Content<ComponentProps<typeof Dialog.Content>> & {
    closeLabel?: string;
    closeAction?: ReactElement;
    bodyClassName?: string;
  }) {
  return (
    <Dialog.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {trigger && <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>}
      <Dialog.Portal container={container}>
        <Dialog.Overlay className={s.scrim} />
        <Dialog.Content
          {...(!description && { "aria-describedby": undefined })}
          {...props}
          className={classes(className)}
          data-placement={placement}
        >
          <Stack className={bodyClassName}>
            <div className={s.title}>
              <Dialog.Title>{title}</Dialog.Title>
              {closeLabel && (
                <Dialog.Close asChild>
                  <IconButton label={closeLabel} icon={<X />} variant="ghost" size="small" />
                </Dialog.Close>
              )}
            </div>
            {description && (
              <Dialog.Description className={s.description}>{description}</Dialog.Description>
            )}
            {children}
            {closeAction && <Dialog.Close asChild>{closeAction}</Dialog.Close>}
          </Stack>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type ConfirmProps = DialogProps &
  Content<ComponentProps<typeof Alert.Content>> & {
    description: ReactNode;
    confirmLabel: string;
    confirmAttributes?: Record<`data-${string}`, string | boolean>;
    cancelLabel: string;
    danger?: boolean;
    pending?: boolean;
    confirmDisabled?: boolean;
    closeOnConfirm?: boolean;
    onConfirm: () => void | boolean | Promise<void | boolean>;
    onConfirmError?: (error: unknown) => void;
    onCancel?: () => void;
  };
export function ConfirmDialog({
  trigger,
  title,
  description,
  children,
  container,
  placement = "center",
  confirmLabel,
  confirmAttributes,
  cancelLabel,
  danger = false,
  pending = false,
  confirmDisabled = false,
  closeOnConfirm = true,
  onConfirm,
  onConfirmError,
  onCancel,
  open,
  defaultOpen = false,
  onOpenChange,
  className,
  ...props
}: ConfirmProps) {
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const busy = pending || submitting;
  function changeOpen(next: boolean) {
    if (open === undefined) setLocalOpen(next);
    onOpenChange?.(next);
  }
  async function confirm() {
    if (pending || confirmDisabled || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    try {
      // 실패 메시지는 호출 화면에서 표시하고 false를 반환하면 창을 유지한다.
      if ((await onConfirm()) !== false && closeOnConfirm) changeOpen(false);
    } catch (error) {
      if (onConfirmError) onConfirmError(error);
      else console.error(error);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }
  return (
    <Alert.Root
      open={open ?? localOpen}
      onOpenChange={next => {
        if (!pending && !inFlight.current) changeOpen(next);
      }}
    >
      {trigger && <Alert.Trigger asChild>{trigger}</Alert.Trigger>}
      <Alert.Portal container={container}>
        <Alert.Overlay className={s.scrim} />
        <Alert.Content
          {...props}
          className={classes(className)}
          data-placement={placement}
          aria-busy={busy || props["aria-busy"]}
        >
          <Stack>
            <div className={s.title}>
              <Alert.Title>{title}</Alert.Title>
            </div>
            <Alert.Description className={s.description}>{description}</Alert.Description>
            {children}
            <Inline justify="end" gap={3}>
              <Alert.Cancel asChild>
                <Button disabled={busy} onClick={onCancel}>
                  {cancelLabel}
                </Button>
              </Alert.Cancel>
              <Alert.Action asChild>
                <Button
                  {...confirmAttributes}
                  variant={danger ? "danger" : "primary"}
                  busy={busy}
                  disabled={confirmDisabled}
                  onClick={event => {
                    event.preventDefault();
                    void confirm();
                  }}
                >
                  {confirmLabel}
                </Button>
              </Alert.Action>
            </Inline>
          </Stack>
        </Alert.Content>
      </Alert.Portal>
    </Alert.Root>
  );
}
