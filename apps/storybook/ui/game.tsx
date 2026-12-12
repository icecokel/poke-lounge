import type { ReactNode } from "react";
import { Badge, Progress } from "./feedback";
import { Heading, Inline, Stack, Text, Panel, ListRow } from "./layout";
import s from "./game.module.css";

export function Sprite({
  src,
  label = "",
  size = 72,
}: {
  src: string;
  label?: string;
  size?: number;
}) {
  return (
    <span className={s.sprite} style={{ width: size, height: size }}>
      <img src={src} alt={label} />
    </span>
  );
}
export function HealthBar({ current, max }: { current: number; max: number }) {
  const ratio = max > 0 ? current / max : 0;
  return (
    <Progress
      label="HP"
      value={current}
      max={max}
      tone={ratio < 0.25 ? "danger" : ratio < 0.5 ? "warning" : "success"}
    />
  );
}
export function PartySlot({
  sprite,
  name,
  level,
  hp,
  maxHp,
  status,
}: {
  sprite: string;
  name: string;
  level: number;
  hp: number;
  maxHp: number;
  status?: ReactNode;
}) {
  return (
    <div className={s.member}>
      <Sprite src={sprite} />
      <Stack gap={2}>
        <Inline justify="space-between">
          <Inline>
            <Heading level={3}>{name}</Heading>
            {status}
          </Inline>
          <Text size="small" tone="muted">
            Lv. {level}
          </Text>
        </Inline>
        <HealthBar current={hp} max={maxHp} />
      </Stack>
    </div>
  );
}
export function BadgeCase({
  badges,
}: {
  badges: { name: string; image: string; earned: boolean }[];
}) {
  return (
    <ul className={s.medals}>
      {badges.map(({ name, image, earned }) => (
        <li key={name} data-earned={earned}>
          <img src={image} alt={name + (earned ? " 획득" : " 미획득")} />
        </li>
      ))}
    </ul>
  );
}
export function DialogueBox({
  speaker,
  children,
  action,
}: {
  speaker: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Panel tone="gold" padding={4}>
      <Stack gap={2}>
        <Heading level={3}>{speaker}</Heading>
        <Text>{children}</Text>
        {action && <Inline justify="end">{action}</Inline>}
      </Stack>
    </Panel>
  );
}
export function RoomRow({
  title,
  count,
  capacity,
  action,
  detail,
}: {
  title: string;
  count: number;
  capacity: number;
  action?: ReactNode;
  detail: string;
}) {
  return (
    <ListRow
      title={
        <Inline>
          <Heading level={3}>{title}</Heading>
          <Badge tone={count >= capacity ? "neutral" : "success"}>
            {count} / {capacity}
          </Badge>
        </Inline>
      }
      description={detail}
      action={action}
    />
  );
}
