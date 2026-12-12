import type { ComponentProps, ReactNode } from "react";
import { Badge } from "./feedback";
import { Button } from "./controls";
import { Heading, Inline, Stack, Text, Panel, ListRow } from "./layout";
import s from "./game.module.css";

export function Sprite({
  src,
  alt,
  size = 72,
  frames = 2,
  frame = 0,
  style,
  ...props
}: Omit<ComponentProps<"img">, "width" | "height"> & {
  src: string;
  alt: string;
  size?: number;
  frames?: 1 | 2;
  frame?: 0 | 1;
}) {
  return (
    <span className={s.sprite} style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- 원본 시트를 정수 픽셀 단위로 자른다. */}
      <img
        draggable={false}
        {...props}
        src={src}
        alt={alt}
        width={size * frames}
        height={size}
        style={{
          transform: frames === 2 && frame === 1 ? "translateX(-50%)" : undefined,
          ...style,
        }}
      />
    </span>
  );
}

type Medal = { name: string; image: string; leader: string; earned: boolean; label: string };
export function BadgeCase({
  badges,
  label,
  staggered = false,
  className,
  ...props
}: ComponentProps<"ul"> & {
  badges: readonly Medal[];
  staggered?: boolean;
  label: string;
}) {
  return (
    <div className={s.case}>
      <ul
        data-staggered={staggered || undefined}
        aria-label={label}
        {...props}
        className={[s.medals, className].filter(Boolean).join(" ")}
      >
        {badges.map(({ name, image, leader, earned, label }, index) => (
          <li
            key={name}
            data-earned={earned}
            style={
              staggered
                ? {
                    gridRow: Math.floor(index / 4) + 1,
                    gridColumn: `${(index % 4) * 2 + 1 + Math.floor(index / 4)} / span 2`,
                  }
                : undefined
            }
          >
            <span className="sr-only">{label}</span>
            {/* eslint-disable-next-line @next/next/no-img-element -- 관장과 배지는 정수 배율로 표시한다. */}
            <img src={leader} alt="" width={42} height={36} draggable={false} />
            {/* eslint-disable-next-line @next/next/no-img-element -- 배지 원본의 픽셀 경계를 유지한다. */}
            <img src={image} alt="" width={24} height={24} draggable={false} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DialogueBox({
  speaker,
  lead,
  children,
  action,
  level = 3,
  headingId,
  indicator,
  ...props
}: ComponentProps<"div"> & {
  speaker: ReactNode;
  lead?: ReactNode;
  action?: ReactNode;
  level?: 1 | 2 | 3;
  headingId?: string;
  indicator?: ReactNode;
}) {
  return (
    <Panel tone="gold" padding={4} aria-live="polite" {...props}>
      <Stack gap={2}>
        {lead && <Text size="small">{lead}</Text>}
        <Heading level={level} id={headingId}>
          {speaker}
        </Heading>
        {children && <Text>{children}</Text>}
        {indicator && <span aria-hidden>{indicator}</span>}
        {action && <Inline justify="end">{action}</Inline>}
      </Stack>
    </Panel>
  );
}

type RoomProps = Omit<ComponentProps<"li">, "title" | "children"> & {
  title: ReactNode;
  status: string;
  count: number;
  countLabel?: ReactNode;
  capacity: number;
  humans: ReactNode;
  mode: ReactNode;
  duration: ReactNode;
  ai: ReactNode;
  joinable: boolean;
  pending?: boolean;
  joinLabel: string;
  unavailableLabel: string;
  joinButtonProps?: { [key: `data-${string}`]: string | boolean | number | undefined } & Omit<
    ComponentProps<typeof Button>,
    "type" | "disabled" | "children" | "onClick"
  >;
  onJoin: () => void;
};
export function RoomRow({
  title,
  status,
  count,
  countLabel,
  capacity,
  humans,
  mode,
  duration,
  ai,
  joinable,
  pending = false,
  joinLabel,
  unavailableLabel,
  joinButtonProps,
  onJoin,
  ...props
}: RoomProps) {
  return (
    <ListRow
      {...props}
      title={
        <Inline>
          <Heading level={3}>{title}</Heading>
          <Badge tone={joinable ? "success" : "neutral"}>{status}</Badge>
        </Inline>
      }
      description={
        <Inline gap={2}>
          <span>{countLabel ?? `${count} / ${capacity}`}</span>
          <span>{humans}</span>
          <span>{mode}</span>
          <span>{duration}</span>
          <span>{ai}</span>
        </Inline>
      }
      action={
        <Button
          size="small"
          variant={joinable ? "primary" : "secondary"}
          {...joinButtonProps}
          disabled={pending || !joinable}
          onClick={onJoin}
        >
          {joinable ? joinLabel : unavailableLabel}
        </Button>
      }
    />
  );
}
