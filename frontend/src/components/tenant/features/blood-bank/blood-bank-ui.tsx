"use client";

import type { ReactNode } from "react";
import { AlertCircle, Inbox } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  humanizeStatus,
  statusTone,
  TONE_STYLES,
  type StatusTone,
} from "./blood-bank.helpers";

/** `can("tenant:blood_bank.donor:create")`; false until permissions have loaded. */
export function useBloodBankCan() {
  const { permissionSlugs, permissionsLoading } = useAuth();
  return (slug: string) =>
    !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
}

export function BloodBankStatusBadge({
  status,
  label,
  tone,
}: {
  status: string | null | undefined;
  label?: string;
  tone?: StatusTone;
}) {
  const style = TONE_STYLES[tone ?? statusTone(status)];
  return (
    <Badge
      variant="outline"
      className="text-[0.625rem] border-0 px-2 whitespace-nowrap"
      style={{
        backgroundColor: style.bg,
        color: style.color,
        fontWeight: 600,
      }}
    >
      {label ?? humanizeStatus(status)}
    </Badge>
  );
}

export function BloodGroupBadge({ group }: { group: string | null | undefined }) {
  return (
    <span
      className="inline-flex min-w-9 items-center justify-center rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
      style={{ fontWeight: 700 }}
    >
      {group ?? "—"}
    </span>
  );
}

export function BloodBankStatGrid({
  items,
  columns = "lg:grid-cols-5",
}: {
  items: Array<{
    label: string;
    value: ReactNode;
    hint?: string;
    color?: string;
  }>;
  columns?: string;
}) {
  return (
    <div className={`grid grid-cols-2 ${columns} gap-3`}>
      {items.map((item) => (
        <div
          key={item.label}
          className="group relative overflow-hidden rounded-xl border border-gray-200 bg-white px-4 py-3.5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md dark:border-zinc-800 dark:bg-black"
        >
          <span
            aria-hidden
            className="absolute inset-x-0 top-0 h-1"
            style={{ background: item.color ?? "var(--brand-primary)" }}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full opacity-10 transition-opacity group-hover:opacity-20"
            style={{ background: item.color ?? "var(--brand-primary)" }}
          />
          <div className="text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400">
            {item.label}
          </div>
          <div
            className="text-2xl text-gray-900 dark:text-white"
            style={{ fontWeight: 700, color: item.color }}
          >
            {item.value}
          </div>
          {item.hint ? (
            <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
              {item.hint}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export function RequiredMark() {
  return <span className="text-red-500">*</span>;
}

export function BloodBankFormSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800 last:border-b-0 items-start">
      <div>
        <h3
          className="text-sm text-gray-900 dark:text-white mb-1"
          style={{ fontWeight: 600 }}
        >
          {title}
        </h3>
        <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
          {description}
        </p>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export function BloodBankField({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div>
      <div
        className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-1"
        style={{ fontWeight: 600 }}
      >
        {label}
      </div>
      <div
        className="text-sm text-gray-900 dark:text-white"
        style={{ fontWeight: 600 }}
      >
        {value ?? "—"}
      </div>
    </div>
  );
}

export function BloodBankDetailSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800 last:border-b-0">
      <div>
        <h3
          className="text-sm text-gray-900 dark:text-white mb-1"
          style={{ fontWeight: 600 }}
        >
          {title}
        </h3>
        {description ? (
          <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      <div>{children}</div>
    </section>
  );
}

export interface TimelineEntry {
  id: string;
  title: string;
  subtitle?: string;
  at: string;
  tone?: StatusTone;
}

/** Vertical timeline; entries come from real event rows, never hard-coded. */
export function BloodBankTimeline({
  entries,
  formatTime,
}: {
  entries: TimelineEntry[];
  formatTime: (iso: string) => string;
}) {
  if (entries.length === 0) {
    return (
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        No activity recorded yet.
      </p>
    );
  }
  return (
    <ol className="relative border-l border-gray-200 dark:border-zinc-800 ml-2 space-y-4">
      {entries.map((entry) => {
        const tone = TONE_STYLES[entry.tone ?? "neutral"];
        return (
          <li key={entry.id} className="ml-4">
            <span
              className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: tone.color }}
            />
            <div
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {entry.title}
            </div>
            {entry.subtitle ? (
              <div className="text-xs text-gray-600 dark:text-zinc-400">
                {entry.subtitle}
              </div>
            ) : null}
            <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {formatTime(entry.at)}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function BloodBankErrorBanner({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}

export function BloodBankEmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 py-12 text-center">
      <Inbox className="h-8 w-8 text-gray-300 dark:text-zinc-600" />
      <div
        className="text-sm text-gray-900 dark:text-white"
        style={{ fontWeight: 600 }}
      >
        {title}
      </div>
      {description ? (
        <div className="max-w-sm text-xs text-gray-500 dark:text-zinc-400">
          {description}
        </div>
      ) : null}
    </div>
  );
}
