"use client";

import { useState, type ReactNode } from "react";
import { AlertCircle, Check, Plus, X, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { addComplaint, removeComplaint, splitComplaints } from "./steps";

export interface RailStep {
  id: string;
  title: string;
  hint: string;
}

/**
 * The step list on the left of a wide dialog. Each step shows whether it is
 * done or has a problem, and a done step shows what was picked in it.
 */
export function StepRail({
  steps,
  current,
  completed,
  errored,
  summaries,
  canSelect,
  onSelect,
}: {
  steps: readonly RailStep[];
  current: number;
  completed: Set<number>;
  errored: Set<number>;
  summaries?: Partial<Record<string, ReactNode>>;
  canSelect: (index: number) => boolean;
  onSelect: (index: number) => void;
}) {
  return (
    <nav aria-label="Steps" className="space-y-1">
      {steps.map((step, index) => {
        const isCurrent = index === current;
        const isDone = completed.has(index) && !isCurrent;
        const hasError = errored.has(index);
        const selectable = canSelect(index);
        const summary = summaries?.[step.id];
        return (
          <button
            key={step.id}
            type="button"
            disabled={!selectable}
            onClick={() => onSelect(index)}
            aria-current={isCurrent ? "step" : undefined}
            className={`group relative flex w-full gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
              isCurrent
                ? "bg-white shadow-sm ring-1 ring-gray-200 dark:bg-black dark:ring-zinc-800"
                : selectable
                  ? "hover:bg-white/70 dark:hover:bg-zinc-900"
                  : "cursor-default opacity-60"
            }`}
          >
            <span
              className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs transition-colors ${
                hasError
                  ? "bg-red-500 text-white"
                  : isDone
                    ? "bg-emerald-500 text-white"
                    : isCurrent
                      ? "text-white"
                      : "bg-gray-200 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400"
              }`}
              style={isCurrent && !hasError ? { backgroundColor: "var(--brand-primary)", fontWeight: 700 } : { fontWeight: 700 }}
            >
              {hasError ? <AlertCircle className="h-4 w-4" /> : isDone ? <Check className="h-4 w-4" /> : index + 1}
            </span>
            <span className="min-w-0 flex-1">
              <span
                className={`block text-sm ${isCurrent ? "text-gray-900 dark:text-white" : "text-gray-700 dark:text-zinc-300"}`}
                style={{ fontWeight: isCurrent ? 700 : 600 }}
              >
                {step.title}
              </span>
              {summary && !isCurrent ? (
                <span className="mt-0.5 block truncate text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                  {summary}
                </span>
              ) : (
                <span className="mt-0.5 block text-[0.6875rem] text-gray-400 dark:text-zinc-500">{step.hint}</span>
              )}
              {hasError && (
                <span className="mt-0.5 block text-[0.6875rem] text-red-600 dark:text-red-400">Needs attention</span>
              )}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/** The same steps as a compact bar, for narrow screens. */
export function StepProgress({
  steps,
  current,
  errored,
}: {
  steps: readonly RailStep[];
  current: number;
  errored: Set<number>;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs">
        <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          Step {current + 1} of {steps.length} · {steps[current].title}
        </span>
        {errored.size > 0 && <span className="text-red-600 dark:text-red-400">Some steps need attention</span>}
      </div>
      <div className="flex gap-1">
        {steps.map((step, index) => (
          <span
            key={step.id}
            className={`h-1.5 flex-1 rounded-full ${
              errored.has(index) ? "bg-red-500" : index > current ? "bg-gray-200 dark:bg-zinc-800" : ""
            }`}
            style={!errored.has(index) && index <= current ? { backgroundColor: "var(--brand-primary)" } : undefined}
          />
        ))}
      </div>
    </div>
  );
}

export function StepHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-5">
      <h3 className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
        {title}
      </h3>
      <p className="mt-0.5 text-sm text-gray-500 dark:text-zinc-400">{description}</p>
    </div>
  );
}

/** A group of related fields inside a step. */
export function FieldGroup({
  title,
  description,
  aside,
  children,
}: {
  title?: string;
  description?: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black md:p-5">
      {(title || aside) && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            {title && (
              <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                {title}
              </h4>
            )}
            {description && <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">{description}</p>}
          </div>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({
  label,
  required,
  hint,
  error,
  className,
  htmlFor,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <Label htmlFor={htmlFor} className="mb-1.5 block text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
        {label}
        {required && <span className="text-red-500"> *</span>}
      </Label>
      {children}
      {error ? (
        <p role="alert" className="mt-1 flex items-center gap-1 text-xs text-red-600 dark:text-red-400">
          <AlertCircle className="h-3 w-3 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[0.6875rem] text-gray-400 dark:text-zinc-500">{hint}</p>
      ) : null}
    </div>
  );
}

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  icon?: LucideIcon;
  /** Accent for the icon when picked, e.g. red for Emergency. */
  accent?: string;
}

/** Big tappable options instead of a dropdown, for short fixed lists. */
export function ChoiceCards<T extends string>({
  options,
  value,
  onChange,
  columns = 3,
  ariaLabel,
  invalid,
}: {
  options: readonly ChoiceOption<T>[];
  value: string;
  onChange: (value: T) => void;
  columns?: 2 | 3 | 4;
  ariaLabel: string;
  invalid?: boolean;
}) {
  const grid = columns === 2 ? "sm:grid-cols-2" : columns === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3";
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={`grid grid-cols-1 gap-2 ${grid}`}>
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={`flex items-start gap-2.5 rounded-lg border p-3 text-left transition-all ${
              active
                ? "ring-2 ring-offset-1 dark:ring-offset-black"
                : invalid
                  ? "border-red-300 hover:border-red-400 dark:border-red-900"
                  : "border-gray-200 hover:border-gray-400 dark:border-zinc-800 dark:hover:border-zinc-600"
            }`}
            style={
              active
                ? {
                    borderColor: "var(--brand-primary)",
                    backgroundColor: "color-mix(in srgb, var(--brand-primary) 5%, transparent)",
                    ["--tw-ring-color" as string]: "var(--brand-primary)",
                  }
                : undefined
            }
          >
            {Icon && (
              <Icon
                className="mt-0.5 h-4 w-4 shrink-0"
                style={{ color: active ? (option.accent ?? "var(--brand-primary)") : undefined }}
              />
            )}
            <span className="min-w-0">
              <span className="block text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                {option.label}
              </span>
              {option.description && (
                <span className="mt-0.5 block text-[0.6875rem] leading-snug text-gray-500 dark:text-zinc-400">
                  {option.description}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Small one-tap fillers under a field ("+3 days", "₹10,000"). */
export function QuickChips({
  options,
}: {
  options: Array<{ label: string; onClick: () => void; active?: boolean }>;
}) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          onClick={option.onClick}
          className={`rounded-full border px-2.5 py-0.5 text-[0.6875rem] transition-colors ${
            option.active
              ? "border-transparent text-white"
              : "border-gray-200 text-gray-600 hover:bg-gray-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
          }`}
          style={option.active ? { backgroundColor: "var(--brand-primary)" } : undefined}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Complaints as chips: type one and press Enter or comma. Stored as the same
 * comma-separated string the API mapping already splits.
 */
export function ComplaintsInput({
  value,
  onChange,
  suggestions = [],
}: {
  value: string;
  onChange: (value: string) => void;
  suggestions?: readonly string[];
}) {
  const [draft, setDraft] = useState("");
  const items = splitComplaints(value);
  const commit = () => {
    if (!draft.trim()) return;
    onChange(addComplaint(value, draft));
    setDraft("");
  };
  const unused = suggestions.filter(
    (s) => !items.some((item) => item.toLowerCase() === s.toLowerCase()),
  );
  return (
    <div>
      <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent px-2 py-1.5 focus-within:ring-2 focus-within:ring-ring/30">
        {items.map((item) => (
          <span
            key={item}
            className="flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-800 dark:bg-zinc-800 dark:text-zinc-200"
          >
            {item}
            <button
              type="button"
              aria-label={`Remove ${item}`}
              onClick={() => onChange(removeComplaint(value, item))}
              className="rounded-full hover:bg-gray-200 dark:hover:bg-zinc-700"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <Input
          value={draft}
          onChange={(e) => {
            const next = e.target.value;
            if (next.endsWith(",")) {
              onChange(addComplaint(value, next.slice(0, -1)));
              setDraft("");
            } else {
              setDraft(next);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Backspace" && !draft && items.length) {
              onChange(removeComplaint(value, items[items.length - 1]));
            }
          }}
          onBlur={commit}
          placeholder={items.length ? "Add another..." : "Type a complaint and press Enter"}
          className="h-7 min-w-40 flex-1 border-0 px-1 shadow-none focus-visible:ring-0"
        />
      </div>
      {unused.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {unused.slice(0, 8).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange(addComplaint(value, s))}
              className="flex items-center gap-0.5 rounded-full border border-dashed border-gray-300 px-2 py-0.5 text-[0.6875rem] text-gray-600 hover:bg-gray-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-900"
            >
              <Plus className="h-3 w-3" />
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ConfirmDiscard({
  open,
  title,
  description,
  confirmLabel,
  secondaryLabel,
  cancelLabel = "Keep editing",
  onCancel,
  onConfirm,
  onSecondary,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  /** A middle choice, e.g. "Save draft & close". */
  secondaryLabel?: string;
  /** Text of the button that backs out; defaults to "Keep editing". */
  cancelLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
  onSecondary?: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>{cancelLabel}</AlertDialogCancel>
          {secondaryLabel && onSecondary && (
            <AlertDialogAction
              onClick={onSecondary}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              {secondaryLabel}
            </AlertDialogAction>
          )}
          <AlertDialogAction onClick={onConfirm} className="bg-red-600 text-white hover:bg-red-700">
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** One row of the review screen. */
export function ReviewRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 text-sm">
      <span className="shrink-0 text-gray-500 dark:text-zinc-400">{label}</span>
      <span className="text-right text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
        {value || <span className="text-gray-400">—</span>}
      </span>
    </div>
  );
}
