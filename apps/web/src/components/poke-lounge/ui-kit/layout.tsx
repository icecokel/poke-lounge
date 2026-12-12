import type { ComponentProps, ReactNode } from "react";
import { Slot } from "@radix-ui/react-slot";
import s from "./layout.module.css";
import theme from "./theme.module.css";

type Box = ComponentProps<"div">;
type Surface = Box & { asChild?: boolean };
type Space = 0 | 1 | 2 | 3 | 4 | 5 | 6;
type Spaced = Box & { gap?: Space };
const space = (n: Space) => `var(--pl-kit-space-${n})`;
const cx = (...classes: (string | undefined)[]) => classes.filter(Boolean).join(" ");

export function Screen({
  dotted = true,
  padded = true,
  className,
  ...props
}: Box & { dotted?: boolean; padded?: boolean }) {
  return (
    <div
      className={cx(theme.scope, s.screen, className)}
      data-dotted={dotted}
      data-padded={padded}
      {...props}
    />
  );
}
export function Container({
  asChild,
  width = "regular",
  className,
  ...props
}: Surface & { width?: "compact" | "regular" | "wide" | "guide" | "multiplayer" }) {
  const Root = asChild ? Slot : "div";
  return <Root className={cx(s.container, className)} data-width={width} {...props} />;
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
  asChild,
  gap = 4,
  min = 240,
  columns = "auto",
  className,
  style,
  ...props
}: Spaced & Surface & { min?: number; columns?: "auto" | "pair" | "controls" }) {
  const Root = asChild ? Slot : "div";
  return (
    <Root
      className={cx(s.grid, className)}
      data-columns={columns}
      style={{
        gap: space(gap),
        gridTemplateColumns:
          columns === "auto" ? `repeat(auto-fit,minmax(min(100%, ${min}px),1fr))` : undefined,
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
  className,
  style,
  ...props
}: Omit<Spaced, "children"> & {
  main: ReactNode;
  aside: ReactNode;
  ratio?: "1:1" | "1:2" | "2:1";
}) {
  return (
    <div className={cx(s.split, className)} style={style} {...props}>
      <div data-ratio={ratio} style={{ gap: space(gap) }}>
        <div>{main}</div>
        <div>{aside}</div>
      </div>
    </div>
  );
}
export function Inset({ asChild, padding = 4, style, ...props }: Surface & { padding?: Space }) {
  const Root = asChild ? Slot : "div";
  return <Root style={{ padding: space(padding), ...style }} {...props} />;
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
export function ActionBar({
  sticky = false,
  status,
  error,
  children,
  className,
  ...props
}: ComponentProps<"footer"> & { sticky?: boolean; status?: ReactNode; error?: ReactNode }) {
  return (
    <footer className={cx(s.actions, className)} data-sticky={sticky} {...props}>
      {status && (
        <div className={s.message} role="status">
          {status}
        </div>
      )}
      {error && (
        <div className={s.message} role="alert">
          {error}
        </div>
      )}
      {children}
    </footer>
  );
}
export function Heading({
  level = 2,
  className,
  ...props
}: ComponentProps<"h2"> & { level?: 1 | 2 | 3 }) {
  const Tag = `h${level}` as const;
  return <Tag className={cx(s.heading, className)} {...props} />;
}
export function Text({
  tone = "normal",
  size = "body",
  className,
  ...props
}: ComponentProps<"p"> & { tone?: "normal" | "muted" | "danger"; size?: "body" | "small" }) {
  return <p className={cx(s.text, className)} data-tone={tone} data-size={size} {...props} />;
}
export function SectionHeader({
  icon,
  title,
  action,
  headingId,
  level = 2,
  ...props
}: Omit<Box, "title" | "children"> & {
  icon?: ReactNode;
  title: ReactNode;
  action?: ReactNode;
  headingId?: string;
  level?: 1 | 2 | 3;
}) {
  return (
    <Inline justify="space-between" {...props}>
      <Inline>
        {icon}
        <Heading id={headingId} level={level}>
          {title}
        </Heading>
      </Inline>
      {action}
    </Inline>
  );
}
export function ScrollArea({
  asChild,
  label,
  maxHeight,
  style,
  className,
  ...props
}: Surface & { label: string; maxHeight?: number | string }) {
  const Root = asChild ? Slot : "div";
  return (
    <Root
      className={cx(s.scroll, className)}
      role={asChild ? undefined : "region"}
      tabIndex={0}
      aria-label={label}
      style={{ maxHeight, ...style }}
      {...props}
    />
  );
}
export function MediaFrame({
  ratio,
  className,
  style,
  ...props
}: ComponentProps<"figure"> & { ratio?: string }) {
  return (
    <figure
      className={cx(s.media, className)}
      style={{ aspectRatio: ratio, ...style }}
      {...props}
    />
  );
}

type ListProps = ({ as?: "ul" } & ComponentProps<"ul">) | ({ as: "ol" } & ComponentProps<"ol">);
export function ItemList(props: ListProps) {
  const className = cx(s.list, props.className);
  if (props.as === "ol") {
    const { as: Tag, ...rest } = props;
    return <Tag {...rest} className={className} />;
  }
  const { as: Tag = "ul", ...rest } = props;
  return <Tag {...rest} className={className} />;
}

export function ListRow({
  title,
  description,
  leading,
  action,
  className,
  ...props
}: Omit<ComponentProps<"li">, "title" | "children"> & {
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <li className={cx(s.row, className)} {...props}>
      {leading}
      <Stack gap={1}>
        {title}
        {description && <div className={s.description}>{description}</div>}
      </Stack>
      {action}
    </li>
  );
}
