import { type ReactElement, type ReactNode } from "react";
import { CircleCheck, Info, TriangleAlert, X, Inbox } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button, IconButton } from "./controls";
import { Stack, Inline, Heading, Text } from "./layout";
import theme from "./theme.module.css";
import s from "./feedback.module.css";

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: TriangleAlert };
type Tone = keyof typeof icons;
export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: Tone | "neutral";
  children: ReactNode;
}) {
  return (
    <span className={s.badge} data-tone={tone}>
      {children}
    </span>
  );
}
export function Notice({
  tone = "info",
  children,
  onDismiss,
  dismissLabel = "닫기",
}: {
  tone?: Tone;
  children: ReactNode;
  onDismiss?: () => void;
  dismissLabel?: string;
}) {
  const Icon = icons[tone];
  return (
    <div className={s.notice} data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      <Icon aria-hidden />
      <div>{children}</div>
      {onDismiss && (
        <IconButton
          size="small"
          variant="ghost"
          label={dismissLabel}
          icon={<X />}
          onClick={onDismiss}
        />
      )}
    </div>
  );
}
export function EmptyState({
  icon = <Inbox />,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className={s.empty}>
      {icon}
      <Heading level={3}>{title}</Heading>
      {description && (
        <Text tone="muted" size="small">
          {description}
        </Text>
      )}
      {action}
    </div>
  );
}
export function Progress({
  label,
  value,
  max = 100,
  tone = "success",
  showValue = true,
}: {
  label: string;
  value: number;
  max?: number;
  tone?: Tone;
  showValue?: boolean;
}) {
  const limit = Math.max(1, max);
  const current = Math.min(limit, Math.max(0, value));
  return (
    <div className={s.progress} data-tone={tone}>
      {showValue && (
        <Inline justify="space-between">
          <span>{label}</span>
          <span>
            {current} / {limit}
          </span>
        </Inline>
      )}
      <progress aria-label={label} value={current} max={limit} />
    </div>
  );
}

type OverlayProps = {
  trigger: ReactElement;
  title: string;
  description: string;
  children?: ReactNode;
  closeLabel?: string;
  placement?: "center" | "bottom";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};
export function Overlay({
  trigger,
  title,
  description,
  children,
  closeLabel = "닫기",
  placement = "center",
  open,
  onOpenChange,
}: OverlayProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={s.scrim} />
        <Dialog.Content
          lang="ko"
          className={theme.scope + " " + s.overlay}
          data-placement={placement}
        >
          <Stack gap={4}>
            <div className={s.title}>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Close asChild>
                <IconButton label={closeLabel} icon={<X />} variant="ghost" size="small" />
              </Dialog.Close>
            </div>
            <Dialog.Description>{description}</Dialog.Description>
            {children}
          </Stack>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function ConfirmDialog({
  confirmLabel,
  cancelLabel = "취소",
  danger = false,
  onConfirm,
  ...props
}: Omit<OverlayProps, "children"> & {
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Overlay {...props}>
      <Inline justify="end" gap={3}>
        <Dialog.Close asChild>
          <Button>{cancelLabel}</Button>
        </Dialog.Close>
        <Dialog.Close asChild>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </Dialog.Close>
      </Inline>
    </Overlay>
  );
}
