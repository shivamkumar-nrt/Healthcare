"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/components/ui/utils";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";

export const BME_PERMISSIONS = {
  equipmentRead: "tenant:biomedical.equipment:read",
  equipmentManage: "tenant:biomedical.equipment:manage",
  maintenanceManage: "tenant:biomedical.maintenance:manage",
  ticketCreate: "tenant:biomedical.ticket:create",
  ticketManage: "tenant:biomedical.ticket:manage",
  reportsRead: "tenant:biomedical.reports:read",
} as const;

/** What the signed-in user may do in this module. */
export function useBmeAccess() {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  return {
    loading: permissionsLoading,
    manageEquipment: has(BME_PERMISSIONS.equipmentManage),
    manageMaintenance: has(BME_PERMISSIONS.maintenanceManage),
    raiseTicket: has(BME_PERMISSIONS.ticketCreate) || has(BME_PERMISSIONS.ticketManage),
    manageTickets: has(BME_PERMISSIONS.ticketManage),
  };
}

/** The branch picked in the header, or undefined for "all I can see". */
export function useBmeBranch(): string | undefined {
  const { activeBranch } = useTenantDashboardContext();
  return activeBranch?.id || undefined;
}

export const errorText = (error: unknown, fallback = "Something went wrong.") =>
  error instanceof Error && error.message ? error.message : fallback;

/** Loads data and reloads it when `deps` change; keeps the last good value on error. */
export function useBmeLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps);
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await run());
    } catch (e) {
      setError(errorText(e, "Could not load data."));
    } finally {
      setLoading(false);
    }
  }, [run]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, loading, error, reload, setData };
}

/** The page's query string, read after mount (null until then) so server and client render alike. */
const noSubscribe = () => () => {};

export function useQueryParams(): URLSearchParams | null {
  const search = useSyncExternalStore(
    noSubscribe,
    () => window.location.search,
    () => null,
  );
  return useMemo(() => (search === null ? null : new URLSearchParams(search)), [search]);
}

export function todayIso(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

export const fmtDateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";

export function fmtMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return "—";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${minutes % 60 ? `${minutes % 60} m` : ""}`.trim();
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

export const fmtMoney = (value: number | null | undefined) =>
  value === null || value === undefined
    ? "—"
    : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);

export const fmtPercent = (value: number | null | undefined) => (value === null || value === undefined ? "—" : `${value}%`);

type Tone = "red" | "amber" | "green" | "blue" | "gray" | "violet";

const TONES: Record<Tone, string> = {
  red: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-900",
  amber: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900",
  blue: "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900",
  violet: "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900",
  gray: "bg-gray-100 text-gray-700 ring-gray-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
};

const TONE_OF: Record<string, Tone> = {
  "In Service": "green",
  "Under Maintenance": "amber",
  Breakdown: "red",
  "Out of Service": "gray",
  Condemned: "gray",
  Critical: "red",
  High: "amber",
  Normal: "gray",
  Medium: "blue",
  Low: "gray",
  Open: "red",
  Assigned: "amber",
  "In Progress": "blue",
  Resolved: "green",
  Closed: "gray",
  Cancelled: "gray",
  Active: "green",
  Expiring: "amber",
  Expired: "red",
  Upcoming: "blue",
  Valid: "green",
  Never: "gray",
  Overdue: "red",
  "Due soon": "amber",
  Scheduled: "green",
  Pass: "green",
  Fail: "red",
  Warranty: "violet",
  AMC: "blue",
  CMC: "violet",
};

export function Pill({ label, tone }: { label: string; tone?: Tone }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[0.6875rem] ring-1 ring-inset ${TONES[tone ?? TONE_OF[label] ?? "gray"]}`}
      style={{ fontWeight: 600 }}
    >
      {label}
    </span>
  );
}

/** A date with its state: red when past, amber when within `soonDays`. */
export function DueDate({ date, today, soonDays = 30 }: { date: string | null; today: string; soonDays?: number }) {
  if (!date) return <span className="text-gray-400">—</span>;
  const days = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const tone = days < 0 ? "text-red-600 dark:text-red-400" : days <= soonDays ? "text-amber-600 dark:text-amber-400" : "text-gray-700 dark:text-zinc-300";
  return (
    <span className={tone} title={days < 0 ? `${-days} days ago` : `in ${days} days`}>
      {fmtDate(date)}
    </span>
  );
}

export function Tile({
  label,
  value,
  hint,
  tone,
  onClick,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: "red" | "amber" | "green";
  onClick?: () => void;
}) {
  const color =
    tone === "red"
      ? "text-red-600 dark:text-red-400"
      : tone === "amber"
        ? "text-amber-600 dark:text-amber-400"
        : tone === "green"
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-gray-900 dark:text-white";
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`rounded-lg border border-gray-200 bg-white p-3 text-left dark:border-zinc-800 dark:bg-zinc-900 ${onClick ? "transition hover:border-gray-300 hover:shadow-sm dark:hover:border-zinc-700" : ""}`}
    >
      <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{label}</div>
      <div className={`text-xl ${color}`} style={{ fontWeight: 700 }}>
        {value}
      </div>
      {hint && <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{hint}</div>}
    </Tag>
  );
}

export function Panel({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-4 py-2.5 dark:border-zinc-800">
        <h2 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          {title}
        </h2>
        {actions}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

/** Plain table with a sticky header; `empty` shows when there are no rows. */
export function Table({
  head,
  children,
  empty,
  isEmpty,
  loading,
}: {
  head: string[];
  children: ReactNode;
  empty: string;
  isEmpty: boolean;
  loading?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-gray-50 text-left text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-3 py-2" style={{ fontWeight: 600 }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 bg-white dark:divide-zinc-800 dark:bg-zinc-950">
          {loading && isEmpty ? (
            <tr>
              <td colSpan={head.length} className="px-3 py-8 text-center text-gray-500">
                <Loader2 className="mx-auto h-4 w-4 animate-spin" />
              </td>
            </tr>
          ) : isEmpty ? (
            <tr>
              <td colSpan={head.length} className="px-3 py-8 text-center text-sm text-gray-500 dark:text-zinc-400">
                {empty}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

export const td = "px-3 py-2 align-top text-gray-700 dark:text-zinc-300";

export function Field({ label, required, children, hint }: { label: string; required?: boolean; children: ReactNode; hint?: string }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </Label>
      {children}
      {hint && <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{hint}</p>}
    </div>
  );
}

/** Radix does not allow an empty item value, so "none" / "all" travels as this. */
const EMPTY = "__none__";

/**
 * The app's themed select. `placeholder` is a choice of its own ("All", "None");
 * `prompt` is only the hint shown until something is picked.
 */
export function SelectField({
  value,
  onChange,
  options,
  placeholder,
  prompt,
  disabled,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string } | string>;
  placeholder?: string;
  prompt?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select
      value={value || (placeholder === undefined ? "" : EMPTY)}
      disabled={disabled}
      onValueChange={(next) => onChange(next === EMPTY ? "" : next)}
    >
      <SelectTrigger className={cn("h-9 w-full text-sm", className)}>
        <SelectValue placeholder={prompt} />
      </SelectTrigger>
      <SelectContent>
        {placeholder !== undefined && <SelectItem value={EMPTY}>{placeholder}</SelectItem>}
        {options.map((o) => {
          const opt = typeof o === "string" ? { value: o, label: o } : o;
          return (
            <SelectItem key={opt.value} value={opt.value}>
              {opt.label}
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

/** The filter row every list screen uses: one line on desktop, stacked on a phone. */
export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <Card className="p-4">
      <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">{children}</div>
    </Card>
  );
}

/** A form dialog with a busy state and an error line. */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  busy,
  error,
  onSubmit,
  children,
  wide,
  destructive,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  children: ReactNode;
  wide?: boolean;
  destructive?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className={wide ? "sm:max-w-3xl" : "sm:max-w-lg"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="max-h-[65vh] space-y-3 overflow-y-auto px-0.5"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          id="bme-form"
        >
          {children}
        </form>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="bme-form" disabled={busy} variant={destructive ? "destructive" : "default"}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Runs a save with busy and error state for a dialog. */
export function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, submit };
}

export function Pager({
  page,
  limit,
  total,
  onPage,
}: {
  page: number;
  limit: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total <= limit) return null;
  return (
    <div className="flex items-center justify-end gap-2 pt-3 text-xs text-gray-500 dark:text-zinc-400">
      <span>
        Page {page} of {pages} · {total} items
      </span>
      <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Button>
      <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Button>
    </div>
  );
}

/** Equipment picker fed by the register; shows code, name and ward. */
export function EquipmentSelect({
  value,
  onChange,
  items,
  disabled,
}: {
  value: string;
  onChange: (id: string) => void;
  items: Array<{ id: string; assetCode: string; name: string; wardName: string | null; branchName?: string }>;
  disabled?: boolean;
}) {
  return (
    <SelectField
      value={value}
      onChange={onChange}
      disabled={disabled}
      prompt="Select equipment"
      options={items.map((e) => ({
        value: e.id,
        label: `${e.assetCode} · ${e.name}${e.wardName ? ` · ${e.wardName}` : ""}${e.branchName ? ` (${e.branchName})` : ""}`,
      }))}
    />
  );
}
