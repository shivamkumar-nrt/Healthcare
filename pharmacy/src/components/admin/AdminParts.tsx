'use client';

import React from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown, Lock } from 'lucide-react';
import { ariaSort, type TableSort } from '@/lib/tableSort';

/**
 * The small pieces the Administration screens share: the page header, a
 * sortable column header, a status pill, an inline field error and the
 * "not part of your role" panel. Same look as Warehouses and Suppliers.
 */

export function AdminHeader({
  icon: Icon,
  title,
  description,
  actions,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
          <Icon className="w-5 h-5 text-info" />
          {title}
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5 max-w-3xl">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function SortHeader<Column extends string>({
  column,
  label,
  sort,
  onSort,
  align = 'left',
}: {
  column: Column;
  label: string;
  sort: TableSort<Column>;
  onSort: (column: Column) => void;
  align?: 'left' | 'right';
}) {
  const isActive = sort.column === column;
  const Icon = !isActive ? ChevronsUpDown : sort.direction === 'ASC' ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={ariaSort(sort, column)}
      className={`px-4 py-2 font-medium ${align === 'right' ? 'text-right' : 'text-left'}`}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`Sort by ${label.toLowerCase()}`}
        className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground transition-colors ${
          isActive ? 'text-foreground' : ''
        }`}
      >
        {label}
        <Icon aria-hidden className={`w-3 h-3 ${isActive ? 'text-primary-emphasis' : 'opacity-40'}`} />
      </button>
    </th>
  );
}

export function StatusPill({ active }: { active: boolean }) {
  return active ? (
    <span className="text-success font-bold">Active</span>
  ) : (
    <span className="text-muted-foreground">Inactive</span>
  );
}

/** The message under a field the form or the API refused. */
export function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span role="alert" className="mt-1.5 block text-xs leading-snug text-danger-emphasis">
      {message}
    </span>
  );
}

export function NotInRole({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
      <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
      <h2 className="text-foreground font-bold">{title}</h2>
      <p className="text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

/** Row-action icon button, as on Warehouses. */
export function RowAction({
  label,
  title,
  onClick,
  disabled,
  tone = 'default',
  children,
}: {
  label: string;
  title?: string;
  onClick: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      aria-label={label}
      className={`p-1.5 rounded-lg hover:bg-muted disabled:opacity-40 disabled:hover:bg-transparent ${
        tone === 'danger' ? 'text-danger-emphasis' : 'text-muted-foreground'
      }`}
    >
      {children}
    </button>
  );
}
