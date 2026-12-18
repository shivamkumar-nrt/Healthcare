"use client";

import type React from "react";
import { cn } from "@/components/ui/utils";

/**
 * The presentational atoms the Procedure Record wizard is built from. They live
 * here rather than inside the page because every step of the wizard — the
 * sessions list, the aesthetic consultation, the record itself and the plan —
 * draws the same numbered card, the same chip and the same tri-state Yes/No.
 * One copy means the five steps cannot drift apart visually.
 */

export function SectionCard({
  n,
  icon,
  title,
  hint,
  aside,
  children,
}: {
  /** The step number in the badge. */
  n?: string;
  /** An icon in the badge instead of a number (read-only screens). */
  icon?: React.ReactNode;
  title: string;
  hint?: string;
  /** Right-aligned header content, e.g. a status badge or a total. */
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex items-center gap-2.5 border-b border-border bg-card/60 px-4 py-3">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground [&_svg]:h-3.5 [&_svg]:w-3.5">
          {icon ?? n}
        </span>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {hint ? (
          <span className="ml-auto text-[0.6875rem] font-light text-muted-foreground">
            {hint}
          </span>
        ) : null}
        {aside ? <div className="ml-auto flex items-center gap-2">{aside}</div> : null}
      </div>
      <div className="px-4 py-4">{children}</div>
    </section>
  );
}

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {label ? (
        <label className="mb-1 block text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </label>
      ) : null}
      {children}
    </div>
  );
}

export function ChipRow({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>;
}

export function Chip({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:border-primary hover:bg-primary/5",
      )}
    >
      {children}
    </button>
  );
}

export function Segmented({
  options,
  value,
  disabled,
  onChange,
}: {
  options: string[];
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-border">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          disabled={disabled}
          onClick={() => onChange(option)}
          className={cn(
            "px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
            value === option
              ? "bg-primary text-primary-foreground"
              : "bg-card text-muted-foreground hover:bg-accent",
          )}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

/**
 * Yes, No, or neither. Clicking the option that is already on clears it, so a
 * question answered by mistake can be put back to unanswered — "not asked" and
 * "answered No" are different things on a clinical record.
 */
export function YesNo({
  value,
  disabled,
  onChange,
}: {
  value: boolean | undefined;
  disabled?: boolean;
  onChange: (value: boolean | undefined) => void;
}) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-border">
      {[true, false].map((option) => (
        <button
          key={String(option)}
          type="button"
          disabled={disabled}
          title={value === option ? "Tap again to clear" : undefined}
          aria-pressed={value === option}
          onClick={() => onChange(value === option ? undefined : option)}
          className={cn(
            "px-3 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
            value === option
              ? "bg-primary text-primary-foreground"
              : "bg-card text-muted-foreground hover:bg-accent",
          )}
        >
          {option ? "Yes" : "No"}
        </button>
      ))}
    </div>
  );
}

export function NativeSelect({
  value,
  options,
  placeholder,
  disabled,
  onChange,
}: {
  value: string;
  options: { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 w-full rounded-md border border-input bg-input-background px-2 text-sm text-foreground disabled:cursor-not-allowed disabled:opacity-60"
    >
      <option value="">{placeholder ?? "Select…"}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
