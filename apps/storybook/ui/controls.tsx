import { useId, type ComponentProps, type ReactNode } from "react";
import * as Primitive from "@radix-ui/react-tabs";
import { Check, LoaderCircle } from "lucide-react";
import s from "./controls.module.css";

type Style = {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "small" | "regular" | "large";
  full?: boolean;
};
function appearance({ variant = "secondary", size = "regular", full }: Style) {
  return { className: s.button, "data-variant": variant, "data-size": size, "data-full": full };
}
type ButtonProps = Omit<ComponentProps<"button">, "className"> & Style & { busy?: boolean };
export function Button({
  variant,
  size,
  full,
  busy = false,
  disabled,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      {...appearance({ variant, size, full })}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy && <LoaderCircle className={s.spinner} aria-hidden />}
      {children}
    </button>
  );
}
export function IconButton({
  label,
  icon,
  ...props
}: Omit<ButtonProps, "children"> & { label: string; icon: ReactNode }) {
  return (
    <Button aria-label={label} title={label} data-icon {...props}>
      {icon}
    </Button>
  );
}
export function ButtonLink({
  variant,
  size,
  full,
  ...props
}: Omit<ComponentProps<"a">, "className"> & Style & { href: string }) {
  return <a {...props} {...appearance({ variant, size, full })} />;
}

type FieldInfo = { label: string; hint?: string; error?: string };
function Field({
  label,
  hint,
  error,
  id,
  children,
}: FieldInfo & { id: string; children: ReactNode }) {
  return (
    <div className={s.field}>
      <label htmlFor={id}>{label}</label>
      {children}
      {(error || hint) && (
        <span id={id + "-help"} role={error ? "alert" : undefined}>
          {error || hint}
        </span>
      )}
    </div>
  );
}
function useField({ label, hint, error, id }: FieldInfo & { id?: string }) {
  const uid = useId();
  const inputId = id ?? uid;
  return {
    field: { label, hint, error, id: inputId },
    input: {
      id: inputId,
      "aria-invalid": error ? true : undefined,
      "aria-describedby": error || hint ? inputId + "-help" : undefined,
    },
  };
}
export function TextField({
  label,
  hint,
  error,
  id,
  ...props
}: FieldInfo & ComponentProps<"input">) {
  const field = useField({ label, hint, error, id });
  return (
    <Field {...field.field}>
      <input {...props} {...field.input} />
    </Field>
  );
}
export function SelectField({
  label,
  hint,
  error,
  id,
  children,
  ...props
}: FieldInfo & ComponentProps<"select">) {
  const field = useField({ label, hint, error, id });
  return (
    <Field {...field.field}>
      <select {...props} {...field.input}>
        {children}
      </select>
    </Field>
  );
}
type ToggleProps = Omit<ComponentProps<"input">, "type" | "role"> & { label: string };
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

type Choice = { value: string; label: string; icon?: ReactNode; disabled?: boolean };
export function ChoiceGroup({
  label,
  options,
  name,
  value,
  defaultValue,
  disabled,
  onChange,
}: {
  label: string;
  options: Choice[];
  name?: string;
  value?: string;
  defaultValue?: string;
  disabled?: boolean;
  onChange?: (value: string) => void;
}) {
  const id = useId();
  return (
    <fieldset className={s.choices} disabled={disabled}>
      <legend>{label}</legend>
      <div>
        {options.map(option => (
          <label key={option.value}>
            <input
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
export function Tabs({
  label,
  items,
  ...props
}: Omit<ComponentProps<typeof Primitive.Root>, "children" | "orientation"> & {
  label: string;
  items: (Choice & { content: ReactNode })[];
}) {
  return (
    <Primitive.Root {...props}>
      <Primitive.List className={s.tabs} aria-label={label}>
        {items.map(({ value, label, icon, disabled }) => (
          <Primitive.Trigger key={value} value={value} disabled={disabled}>
            {icon}
            {label}
          </Primitive.Trigger>
        ))}
      </Primitive.List>
      {items.map(({ value, content }) => (
        <Primitive.Content className={s.tabBody} key={value} value={value}>
          {content}
        </Primitive.Content>
      ))}
    </Primitive.Root>
  );
}
