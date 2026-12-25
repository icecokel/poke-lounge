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
  labelHidden?: boolean;
  fieldClassName?: string;
};
export function TextField({
  label,
  hint,
  error,
  action,
  labelHidden,
  fieldClassName,
  id,
  ...props
}: FieldProps) {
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
    <div className={[s.field, fieldClassName].filter(Boolean).join(" ")}>
      <label className={labelHidden ? "sr-only" : undefined} htmlFor={inputId}>
        {label}
      </label>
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
export function Switch({
  label,
  labelClassName,
  ...props
}: ToggleProps & { labelClassName?: string }) {
  return (
    <label className={[s.check, labelClassName].filter(Boolean).join(" ")}>
      <input type="checkbox" role="switch" {...props} />
      <span aria-hidden />
      {label}
    </label>
  );
}

type DataAttributes = { [name: `data-${string}`]: string | boolean | number | undefined };

type Choice = { value: string; label: ReactNode; icon?: ReactNode; disabled?: boolean };
type ChoiceProps<Value extends string | number> = Omit<
  ComponentProps<"fieldset">,
  "onChange" | "defaultValue" | "children"
> & {
  label: ReactNode;
  options: readonly (Omit<Choice, "value"> & {
    value: Value;
    inputProps?: DataAttributes &
      Omit<
        ComponentProps<"input">,
        "type" | "name" | "value" | "defaultChecked" | "checked" | "onChange" | "disabled"
      >;
  })[];
  value?: Value;
  defaultValue?: Value;
  onChange?: (value: Value) => void;
};
export function ChoiceGroup<Value extends string | number>({
  label,
  options,
  name,
  value,
  defaultValue,
  onChange,
  className,
  ...props
}: ChoiceProps<Value>) {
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
  triggerProps?: DataAttributes &
    Omit<ComponentProps<typeof Primitive.Trigger>, "value" | "children" | "disabled">;
  panelProps?: DataAttributes &
    Omit<ComponentProps<typeof Primitive.Content>, "value" | "children" | "forceMount">;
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
