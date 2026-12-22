"use client";

import { useId, type ComponentProps } from "react";
import { cx } from "@/lib/cx";

interface FieldProps {
  label: string;
  hint?: string;
  error?: string;
  /** The suite's mono font — room codes, links, vote input. */
  mono?: boolean;
  /** Keep the label for screen readers only (when a button next to the field says it). */
  hideLabel?: boolean;
}

export const inputClasses = (error: boolean, mono: boolean | undefined) =>
  cx(
    "w-full rounded-md border bg-card px-3.5 text-body text-ink outline-none transition-[border-color,box-shadow]",
    "placeholder:text-muted focus:border-focus focus:shadow-[0_0_0_3px_var(--violet-soft)] focus-visible:outline-none",
    error ? "border-problem" : "border-line",
    mono && "font-mono text-meta tracking-[0.02em]",
  );

function FieldShell({
  id,
  label,
  hint,
  error,
  hideLabel,
  children,
}: FieldProps & { id: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={hideLabel ? "sr-only" : "text-label text-ink"}>
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-msg`} role="alert" className="text-meta text-problem">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-msg`} className="text-meta text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  mono,
  hideLabel,
  className,
  ...props
}: FieldProps & ComponentProps<"input">) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} hideLabel={hideLabel}>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? `${id}-msg` : undefined}
        className={cx(inputClasses(Boolean(error), mono), "h-11", className)}
        {...props}
      />
    </FieldShell>
  );
}

export function TextArea({ label, hint, error, mono, className, ...props }: FieldProps & ComponentProps<"textarea">) {
  const id = useId();
  return (
    <FieldShell id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={hint || error ? `${id}-msg` : undefined}
        className={cx(inputClasses(Boolean(error), mono), "resize-y py-2.5", className)}
        {...props}
      />
    </FieldShell>
  );
}
