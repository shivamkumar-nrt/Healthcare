"use client";

import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";

export const EMPTY_VALUE = "N/A";

export function toDisplayText(value: unknown, fallback = EMPTY_VALUE) {
  if (typeof value === "string" && value.trim()) {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  return fallback;
}

export function formatProcedureCurrency(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

export function mapProcedureInventoryServerError<TField extends string>(
  error: unknown,
  fields: TField[],
  setError: (field: TField | "root", issue: { type: string; message: string }) => void,
) {
  const message =
    error instanceof Error ? error.message : "Failed to save procedure inventory record";
  const lowered = message.toLowerCase();
  const field = fields.find((candidate) =>
    lowered.includes(candidate.toLowerCase()),
  );

  if (field) {
    setError(field, { type: "server", message });
    return message;
  }

  setError("root", { type: "server", message });
  return message;
}

export function InventoryStatusBadge({
  label,
  styles,
}: {
  label: string;
  styles: Record<string, { color: string; bg: string }>;
}) {
  const style = styles[label] ?? { color: "#6b7280", bg: "rgba(107,114,128,0.12)" };

  return (
    <Badge
      variant="outline"
      className="text-[0.625rem] border-0 px-2"
      style={{
        backgroundColor: style.bg,
        color: style.color,
        fontWeight: 600,
      }}
    >
      {label}
    </Badge>
  );
}

export function InventoryStatGrid({
  items,
  columns = "lg:grid-cols-5",
}: {
  items: Array<{ label: string; value: ReactNode; color?: string }>;
  columns?: string;
}) {
  return (
    <div className={`grid grid-cols-2 ${columns} gap-3`}>
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5"
        >
          <div className="text-xs text-gray-500 dark:text-zinc-400">
            {item.label}
          </div>
          <div
            className="text-2xl text-gray-900 dark:text-white"
            style={{ fontWeight: 700, color: item.color }}
          >
            {item.value}
          </div>
        </div>
      ))}
    </div>
  );
}

export function InventoryFormSection({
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

export function InventoryField({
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
        {value}
      </div>
    </div>
  );
}

export function InventoryDetailSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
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
        <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
          {description}
        </p>
      </div>
      <div>{children}</div>
    </section>
  );
}
