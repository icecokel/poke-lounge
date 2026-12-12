"use client";

import { useId, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { Slot } from "@radix-ui/react-slot";
import * as Primitive from "@radix-ui/react-tabs";
import { Check, LoaderCircle } from "lucide-react";
import s from "./controls.module.css";

type Style = {
  variant?: "primary" | "secondary" | "ready" | "danger" | "ghost" | "link";
  size?: "small" | "regular" | "large" | "touch";
  full?: boolean;
  className?: string;
};
function appearance({ variant = "secondary", size = "regular", full, className }: Style) {
  return {
    className: [s.button, className].filter(Boolean).join(" "),
    "data-variant": variant,
    "data-size": size,
    "data-full": full,
  };
}

type ButtonProps = ComponentProps<"button"> & Style & { busy?: boolean; selected?: boolean };
export function Button({
  variant,
  size,
  full,
  className,
  busy = false,
  selected,
  disabled,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...appearance({ variant, size, full, className })}
      data-selected={selected}
      aria-pressed={selected}
      {...props}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || props["aria-busy"]}
    >
      {busy && <LoaderCircle className={s.spinner} aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  icon,
  bar = false,
  ...props
}: Omit<ButtonProps, "children"> & { label: string; icon: ReactNode; bar?: boolean }) {
  return (
    <Button aria-label={label} title={label} data-icon data-bar={bar} {...props}>
      {icon}
    </Button>
  );
}

type LinkProps = Style &
  ComponentProps<"a"> &
  ({ asChild?: false; href: string } | { asChild: true; children: ReactElement });
export function ButtonLink({ variant, size, full, className, asChild, ...props }: LinkProps) {
  const Root = asChild ? Slot : "a";
  return <Root {...appearance({ variant, size, full, className })} {...props} />;
}

type FieldProps = Omit<ComponentProps<"input">, "type"> & {
  type?: "text" | "password" | "email" | "search" | "url" | "tel";
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  action?: ReactNode;
};
export function TextField({ label, hint, error, action, id, ...props }: FieldProps) {
  const uid = useId();
  const inputId = id ?? uid;
  const describedBy = [
    props["aria-describedby"],
    hint && inputId + "-hint",
    error && inputId + "-error",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={s.field}>
      <label htmlFor={inputId}>{label}</label>
      <div className={s.inputRow}>
        <input
          {...props}
          id={inputId}
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={describedBy || undefined}
        />
        {action}
      </div>
      {hint && (
        <div className={s.hint} id={inputId + "-hint"}>
          {hint}
        </div>
      )}
      {error && (
        <div className={s.hint} id={inputId + "-error"} role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

type ToggleProps = Omit<ComponentProps<"input">, "type" | "role"> & { label: ReactNode };
export function Checkbox({ label, ...props }: ToggleProps) {
  return (
    <label className={s.check}>
      <input type="checkbox" {...props} />
      {label}
    </label>
  );
}
export function Switch({ label, ...props }: ToggleProps) {
  return (
    <label className={s.check}>
      <input type="checkbox" role="switch" {...props} />
      <span aria-hidden />
      {label}
    </label>
  );
}

type Choice = { value: string; label: ReactNode; icon?: ReactNode; disabled?: boolean };
type ChoiceProps = Omit<ComponentProps<"fieldset">, "onChange" | "defaultValue" | "children"> & {
  label: ReactNode;
  options: readonly (Choice & {
    inputProps?: Omit<
      ComponentProps<"input">,
      "type" | "name" | "value" | "defaultChecked" | "checked" | "onChange" | "disabled"
    >;
  })[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
};
export function ChoiceGroup({
  label,
  options,
  name,
  value,
  defaultValue,
  onChange,
  className,
  ...props
}: ChoiceProps) {
  const id = useId();
  return (
    <fieldset className={[s.choices, className].filter(Boolean).join(" ")} {...props}>
      <legend>{label}</legend>
      <div>
        {options.map(option => (
          <label key={option.value}>
            <input
              {...option.inputProps}
              type="radio"
              name={name ?? id}
              value={option.value}
              checked={value === undefined ? undefined : value === option.value}
              defaultChecked={value === undefined ? defaultValue === option.value : undefined}
              disabled={option.disabled}
              onChange={() => onChange?.(option.value)}
            />
            <span aria-hidden>
              <Check />
            </span>
            {option.icon}
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type TabItem = Choice & {
  content: ReactNode;
  triggerProps?: Omit<ComponentProps<typeof Primitive.Trigger>, "value" | "children" | "disabled">;
  panelProps?: Omit<ComponentProps<typeof Primitive.Content>, "value" | "children" | "forceMount">;
};
export function Tabs({
  label,
  items,
  keepMounted = false,
  ...props
}: Omit<ComponentProps<typeof Primitive.Root>, "children" | "orientation"> & {
  label: string;
  items: readonly TabItem[];
  keepMounted?: boolean;
}) {
  return (
    <Primitive.Root {...props}>
      <Primitive.List className={s.tabs} aria-label={label}>
        {items.map(({ value, label, icon, disabled, triggerProps }) => (
          <Primitive.Trigger key={value} value={value} disabled={disabled} {...triggerProps}>
            {icon}
            {label}
          </Primitive.Trigger>
        ))}
      </Primitive.List>
      {items.map(({ value, content, panelProps }) => (
        <Primitive.Content
          {...panelProps}
          key={value}
          value={value}
          forceMount={keepMounted || undefined}
          className={[s.tabBody, panelProps?.className].filter(Boolean).join(" ")}
        >
          {content}
        </Primitive.Content>
      ))}
    </Primitive.Root>
  );
}
