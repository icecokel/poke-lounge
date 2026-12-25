import type { ComponentProps, ReactNode } from "react";
import { CircleCheck, Info, TriangleAlert, Inbox, X } from "lucide-react";
import { IconButton } from "./controls";
import { Inline, Heading, Text } from "./layout";
import s from "./feedback.module.css";

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: TriangleAlert };
type Tone = keyof typeof icons;

export function Badge({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: Tone | "neutral" }) {
  return (
    <span className={[s.badge, className].filter(Boolean).join(" ")} data-tone={tone} {...props} />
  );
}

type NoticeProps = ComponentProps<"div"> & {
  tone?: Tone;
  action?: ReactNode;
  announce?: boolean;
} & ({ onDismiss: () => void; dismissLabel: string } | { onDismiss?: never; dismissLabel?: never });
export function Notice({
  tone = "info",
  children,
  action,
  announce = true,
  onDismiss,
  dismissLabel,
  className,
  ...props
}: NoticeProps) {
  const Icon = icons[tone];
  const role = tone === "danger" ? "alert" : "status";
  return (
    <div
      className={[s.notice, className].filter(Boolean).join(" ")}
      data-tone={tone}
      role={announce ? role : undefined}
      {...props}
    >
      <Icon aria-hidden />
      <div>{children}</div>
      {action}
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
  icon,
  title,
  description,
  action,
  compact = false,
  className,
  ...props
}: Omit<ComponentProps<"div">, "title" | "children"> & {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={[s.empty, className].filter(Boolean).join(" ")}
      data-compact={compact}
      {...props}
    >
      {icon === undefined ? !compact && <Inbox aria-hidden /> : icon}
      {compact ? <Text size="small">{title}</Text> : <Heading level={3}>{title}</Heading>}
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
  ...props
}: Omit<ComponentProps<"progress">, "value" | "max" | "children"> & {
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
      <progress aria-label={label} {...props} value={current} max={limit} />
    </div>
  );
}
