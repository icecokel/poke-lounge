import { Children } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import s from "./layout.module.css";
import theme from "./theme.module.css";

type Box = ComponentProps<"div">;
type Space = 0 | 1 | 2 | 3 | 4 | 5 | 6;
type Spaced = Box & { gap?: Space };
const space = (n: Space) => `var(--space-${n})`;
const cx = (...classes: (string | undefined)[]) => classes.filter(Boolean).join(" ");

export function Screen({ className, ...props }: Box) {
  return <div className={cx(theme.scope, s.screen, className)} {...props} />;
}
export function Container({
  width = "regular",
  className,
  ...props
}: Box & { width?: "compact" | "regular" | "wide" }) {
  return <div className={cx(s.container, className)} data-width={width} {...props} />;
}
export function Stack({ gap = 4, className, style, ...props }: Spaced) {
  return (
    <div className={cx(s.stack, className)} style={{ gap: space(gap), ...style }} {...props} />
  );
}
export function Inline({
  gap = 2,
  justify = "start",
  className,
  style,
  ...props
}: Spaced & { justify?: "start" | "center" | "end" | "space-between" }) {
  return (
    <div
      className={cx(s.inline, className)}
      style={{ gap: space(gap), justifyContent: justify, ...style }}
      {...props}
    />
  );
}
export function Grid({
  gap = 4,
  min = 240,
  className,
  style,
  ...props
}: Spaced & { min?: number }) {
  return (
    <div
      className={cx(s.grid, className)}
      style={{
        gap: space(gap),
        gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`,
        ...style,
      }}
      {...props}
    />
  );
}
export function Split({
  main,
  aside,
  ratio = "2:1",
  gap = 4,
}: {
  main: ReactNode;
  aside: ReactNode;
  ratio?: "2:1" | "1:1" | "1:2";
  gap?: Space;
}) {
  return (
    <div className={s.split}>
      <div data-ratio={ratio} style={{ gap: space(gap) }}>
        <div>{main}</div>
        <div>{aside}</div>
      </div>
    </div>
  );
}
export function Inset({ padding = 4, style, ...props }: Box & { padding?: Space }) {
  return <div style={{ padding: space(padding), ...style }} {...props} />;
}
export function Frame({ className, ...props }: Box) {
  return <div className={cx(s.frame, className)} {...props} />;
}
export function Panel({
  tone = "paper",
  padding = 5,
  className,
  ...props
}: ComponentProps<typeof Inset> & { tone?: "paper" | "soft" | "gold" | "plain" }) {
  return <Inset className={cx(s.panel, className)} data-tone={tone} padding={padding} {...props} />;
}
export function ActionBar({ children, sticky = false }: { children: ReactNode; sticky?: boolean }) {
  return (
    <div className={s.actions} data-sticky={sticky}>
      {children}
    </div>
  );
}
export function Divider() {
  return <hr className={s.divider} />;
}
export function Heading({ level = 2, children }: { level?: 1 | 2 | 3; children: ReactNode }) {
  const Tag = `h${level}` as const;
  return <Tag className={s.heading}>{children}</Tag>;
}
export function Text({
  tone = "normal",
  size = "body",
  children,
}: {
  tone?: "normal" | "muted" | "danger";
  size?: "body" | "small";
  children: ReactNode;
}) {
  return (
    <p className={s.text} data-tone={tone} data-size={size}>
      {children}
    </p>
  );
}
export function SectionHeader({
  icon,
  title,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Inline justify="space-between">
      <Inline>
        {icon}
        <Heading>{title}</Heading>
      </Inline>
      {action}
    </Inline>
  );
}
export function TopBar({
  leading,
  title,
  actions,
}: {
  leading?: ReactNode;
  title: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={s.top}>
      <Inline>
        {leading}
        <Heading>{title}</Heading>
      </Inline>
      {actions}
    </header>
  );
}
export function PageLayout({
  header,
  children,
  footer,
}: {
  header: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Frame>
      {header}
      <Inset padding={5}>{children}</Inset>
      {footer}
    </Frame>
  );
}
export function Banner({
  image,
  eyebrow,
  title,
  children,
}: {
  image: string;
  eyebrow?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className={s.banner} style={{ "--art": `url("${image}")` } as CSSProperties}>
      <Stack gap={3}>
        {eyebrow && <div className={s.kicker}>{eyebrow}</div>}
        <Heading level={1}>{title}</Heading>
        {children}
      </Stack>
    </header>
  );
}

export function ScrollArea({
  label,
  maxHeight = 280,
  children,
}: {
  label: string;
  maxHeight?: number;
  children: ReactNode;
}) {
  return (
    <div tabIndex={0} role="region" aria-label={label} className={s.scroll} style={{ maxHeight }}>
      {children}
    </div>
  );
}
export function MediaFrame({
  ratio = "16 / 9",
  children,
}: {
  ratio?: "16 / 9" | "4 / 3" | "1 / 1";
  children: ReactNode;
}) {
  return (
    <div className={s.media} style={{ aspectRatio: ratio }}>
      {children}
    </div>
  );
}
export function ItemList({ children }: { children: ReactNode }) {
  return (
    <ul className={s.list}>{Children.map(children, child => child != null && <li>{child}</li>)}</ul>
  );
}
export function ListRow({
  title,
  description,
  leading,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Inline justify="space-between" gap={3}>
      <Inline gap={3} className={s.rowContent}>
        {leading}
        <Stack gap={1}>
          {title}
          {description && (
            <Text size="small" tone="muted">
              {description}
            </Text>
          )}
        </Stack>
      </Inline>
      {action}
    </Inline>
  );
}
