'use client';

import React, { useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import type { ProfileFigure } from '@/lib/pharmacyApi';
import { count, formatDate, money } from '@/lib/format';
import { DataTable } from '@/components/ui/DataTable';

/**
 * The pieces a relationship profile is built from: labelled details, figure
 * tiles, and titled panels holding a plain table. Shared by the customer and
 * doctor profiles so the two read the same way.
 */

export function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">
        {label}
      </dt>
      <dd className="text-foreground">{value}</dd>
    </div>
  );
}

export function Figure({ figure }: { figure: ProfileFigure }) {
  const shown =
    figure.value === null
      ? '—'
      : figure.kind === 'money'
        ? money(Number(figure.value))
        : figure.kind === 'count'
          ? count(Number(figure.value))
          : figure.kind === 'date'
            ? formatDate(String(figure.value))
            : String(figure.value);

  return (
    <div
      className={`rounded-xl border p-3 ${
        figure.tone === 'bad'
          ? 'border-danger/40 bg-danger/10'
          : figure.tone === 'warn'
            ? 'border-warning/40 bg-warning/10'
            : 'border-border bg-card'
      }`}
    >
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
        {figure.label}
      </p>
      <p className="text-base font-bold text-foreground tabular-nums">{shown}</p>
    </div>
  );
}

export function Panel({
  title,
  icon: Icon,
  rows,
  children,
}: {
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  rows: number;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border bg-card overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border bg-muted/30 px-4 py-2">
        <Icon className="w-3.5 h-3.5 text-muted-foreground" />
        <h3 className="text-xs font-bold text-foreground">{title}</h3>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {count(rows)}
        </span>
      </header>
      {rows === 0 ? (
        <p className="px-4 py-3 text-xs text-muted-foreground">None yet.</p>
      ) : (
        <div className="overflow-x-auto">{children}</div>
      )}
    </section>
  );
}

/**
 * A panel's rows in the shared list table, paged in the browser - a profile
 * holds each list in full. Refresh stays with the profile page that loads it.
 */
export function Table({ head, rows, noun = 'rows' }: { head: string[]; rows: string[][]; noun?: string }) {
  const columns = useMemo<ColumnDef<string[]>[]>(
    () =>
      head.map((label, index) => ({
        id: `${index}`,
        header: label,
        meta: { className: `text-xs text-foreground ${index > 0 ? 'tabular-nums' : ''}` },
        cell: ({ row }) => row.original[index],
      })),
    [head],
  );

  return <DataTable columns={columns} data={rows} noun={noun} noBorder stickyLastColumn={false} />;
}
