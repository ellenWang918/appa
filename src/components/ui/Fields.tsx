import type { ComponentPropsWithRef, ReactNode } from "react";

type FieldLabel = {
  label: ReactNode;
  labelClassName?: string;
  hideLabel?: boolean;
};

export function Field({
  label,
  labelClassName = "field",
  hideLabel,
  children,
}: FieldLabel & { children: ReactNode }) {
  return (
    <label className={labelClassName || undefined}>
      {hideLabel ? <span className="sr-only">{label}</span> : label}
      {children}
    </label>
  );
}

export function InputField({
  label,
  labelClassName,
  hideLabel,
  ...input
}: FieldLabel & ComponentPropsWithRef<"input">) {
  return (
    <Field label={label} labelClassName={labelClassName} hideLabel={hideLabel}>
      <input {...input} />
    </Field>
  );
}
