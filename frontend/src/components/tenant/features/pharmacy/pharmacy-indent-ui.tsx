"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, PackageOpen, X } from "lucide-react";
import { type ColumnDef } from "@tanstack/react-table";
import { Card } from "@/components/ui/card";
import {
  type PharmacyIndent,
  type PharmacyIndentItem,
} from "@/services/pharmacy.service";

/**
 * How each state reads.
 *
 * `Partially Issued` is amber rather than green because it is unfinished work
 * sitting in someone's queue, not a completed transfer.
 */
const indentStatusConfig: Record<string, { color: string }> = {
  Draft: { color: "#6b7280" },
  Submitted: { color: "#3b82f6" },
  Approved: { color: "#8b5cf6" },
  "Partially Issued": { color: "#f59e0b" },
  Issued: { color: "#10b981" },
  Cancelled: { color: "#6b7280" },
};

export const formatIndentDate = (iso: string | null) => {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

/** Issued against requested, which is what tells a store what is still owed. */
const indentTotals = (indent: PharmacyIndent) =>
  indent.items.reduce(
    (totals, item) => ({
      requested: totals.requested + item.requestedQty,
      issued: totals.issued + item.issuedQty,
      consumed: totals.consumed + item.consumedQty,
      returned: totals.returned + item.returnedQty,
    }),
    { requested: 0, issued: 0, consumed: 0, returned: 0 },
  );

export function createIndentColumns({
  expandedId,
  onToggle,
}: {
  expandedId: string | null;
  onToggle: (id: string) => void;
}): ColumnDef<PharmacyIndent, unknown>[] {
  return [
    {
      id: "expand",
      header: "",
      enableSorting: false,
      cell: ({ row }) => {
        const open = expandedId === row.original.id;
        const Icon = open ? ChevronDown : ChevronRight;
        return (
          <button
            type="button"
            aria-label={open ? "Hide lines" : "Show lines"}
            onClick={() => onToggle(row.original.id)}
            className="flex items-center justify-center text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
          >
            <Icon className="w-4 h-4" />
          </button>
        );
      },
      meta: { headerClassName: "w-8", className: "w-8" },
    },
    {
      accessorKey: "code",
      header: "Ref",
      cell: ({ row }) => (
        <span className="text-xs text-gray-900 dark:text-zinc-100 whitespace-nowrap">
          {row.original.code}
        </span>
      ),
    },
    {
      accessorKey: "departmentStore",
      header: "Requested for",
      cell: ({ row }) => {
        const indent = row.original;
        return (
          <div>
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 500 }}
            >
              {indent.departmentStore?.name ?? "—"}
            </p>
            {indent.purpose ? (
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate max-w-[220px]">
                {indent.purpose}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "lines",
      header: "Lines",
      cell: ({ row }) => (
        <span className="text-xs text-gray-600 dark:text-zinc-300 tabular-nums">
          {row.original.items.length}
        </span>
      ),
    },
    {
      id: "progress",
      header: "Issued / requested",
      cell: ({ row }) => {
        const totals = indentTotals(row.original);
        const complete =
          totals.requested > 0 && totals.issued >= totals.requested;
        return (
          <span
            className="text-xs tabular-nums whitespace-nowrap"
            style={{
              color: complete ? "#10b981" : undefined,
              fontWeight: complete ? 500 : undefined,
            }}
          >
            {totals.issued.toLocaleString("en-IN")} /{" "}
            {totals.requested.toLocaleString("en-IN")}
          </span>
        );
      },
    },
    {
      id: "consumed",
      header: "Consumed",
      cell: ({ row }) => {
        const totals = indentTotals(row.original);
        return (
          <span className="text-xs text-gray-600 dark:text-zinc-300 tabular-nums">
            {totals.consumed.toLocaleString("en-IN")}
            {totals.returned > 0 ? (
              <span className="text-gray-400 dark:text-zinc-500">
                {" "}
                ({totals.returned.toLocaleString("en-IN")} returned)
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      accessorKey: "requestedAt",
      header: "Raised",
      cell: ({ row }) => (
        <span className="text-xs text-gray-600 dark:text-zinc-300 whitespace-nowrap">
          {formatIndentDate(row.original.requestedAt)}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const indent = row.original;
        const cfg = indentStatusConfig[indent.status] ?? { color: "#6b7280" };
        return (
          <div>
            <span
              className="text-xs whitespace-nowrap"
              style={{ fontWeight: 500, color: cfg.color }}
            >
              {indent.status}
            </span>
            {indent.cancelReason ? (
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate max-w-[180px]">
                {indent.cancelReason}
              </p>
            ) : null}
          </div>
        );
      },
    },
  ];
}

export function IndentMobileCard({
  indent,
  expanded,
  onToggle,
}: {
  indent: PharmacyIndent;
  expanded: boolean;
  onToggle: () => void;
}) {
  const cfg = indentStatusConfig[indent.status] ?? { color: "#6b7280" };
  const totals = indentTotals(indent);

  return (
    <Card className="p-3">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-start justify-between gap-3 text-left"
      >
        <div className="min-w-0">
          <p
            className="text-sm text-gray-900 dark:text-white truncate"
            style={{ fontWeight: 500 }}
          >
            {indent.departmentStore?.name ?? "—"}
          </p>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
            {indent.code} · {formatIndentDate(indent.requestedAt)}
          </p>
        </div>
        <span
          className="text-[0.625rem] px-1.5 py-0.5 rounded shrink-0"
          style={{ color: cfg.color, backgroundColor: `${cfg.color}1a` }}
        >
          {indent.status}
        </span>
      </button>

      <div className="grid grid-cols-3 gap-2 mt-3">
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Lines
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
            {indent.items.length}
          </p>
        </div>
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Issued / req
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
            {totals.issued} / {totals.requested}
          </p>
        </div>
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Consumed
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
            {totals.consumed}
          </p>
        </div>
      </div>

      {expanded ? (
        <div className="mt-3 pt-3 border-t border-gray-100 dark:border-zinc-800 space-y-2">
          {indent.items.map((item) => (
            <div key={item.id} className="flex justify-between gap-3">
              <span className="text-xs text-gray-600 dark:text-zinc-300 truncate">
                {item.medicineName}
              </span>
              <span className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums whitespace-nowrap">
                {item.issuedQty} / {item.requestedQty}
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </Card>
  );
}

/**
 * The lines of one indent.
 *
 * Requested, issued, consumed and returned are shown together because the
 * interesting number is the difference between them: stock issued to a room
 * and neither consumed nor returned is unaccounted for, and that is what a
 * sub-store audit is looking for.
 */
export function IndentDetailPanel({
  indent,
  onClose,
}: {
  indent: PharmacyIndent | null;
  onClose: () => void;
}) {
  if (!indent) return null;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800">
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-gray-100 dark:border-zinc-800">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {indent.code}
            <span className="text-gray-400 dark:text-zinc-500">
              {" "}
              · {indent.departmentStore?.name ?? "—"}
            </span>
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            Raised {formatIndentDate(indent.requestedAt)}
            {indent.requiredBy
              ? ` · required by ${formatIndentDate(indent.requiredBy)}`
              : ""}
            {indent.issuedAt
              ? ` · issued ${formatIndentDate(indent.issuedAt)}`
              : ""}
          </p>
          {indent.notes ? (
            <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
              {indent.notes}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr>
              <th className="px-4 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Medicine
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Requested
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Approved
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Issued
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Consumed
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Returned
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Unaccounted
              </th>
            </tr>
          </thead>
          <tbody>
            {indent.items.map((item) => {
              const unaccounted =
                item.issuedQty - item.consumedQty - item.returnedQty;
              return (
                <tr
                  key={item.id}
                  className="border-t border-gray-100 dark:border-zinc-800"
                >
                  <td className="px-4 py-2 text-xs text-gray-900 dark:text-zinc-100">
                    {item.medicineName}
                    {item.notes ? (
                      <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        {item.notes}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2 text-xs text-right text-gray-600 dark:text-zinc-300 tabular-nums">
                    {item.requestedQty}
                  </td>
                  <td className="px-4 py-2 text-xs text-right text-gray-600 dark:text-zinc-300 tabular-nums">
                    {item.approvedQty}
                  </td>
                  <td className="px-4 py-2 text-xs text-right text-gray-900 dark:text-zinc-100 tabular-nums">
                    {item.issuedQty}
                  </td>
                  <td className="px-4 py-2 text-xs text-right text-gray-600 dark:text-zinc-300 tabular-nums">
                    {item.consumedQty}
                  </td>
                  <td className="px-4 py-2 text-xs text-right text-gray-600 dark:text-zinc-300 tabular-nums">
                    {item.returnedQty}
                  </td>
                  <td
                    className="px-4 py-2 text-xs text-right tabular-nums"
                    style={{
                      color: unaccounted > 0 ? "#f59e0b" : undefined,
                      fontWeight: unaccounted > 0 ? 500 : undefined,
                    }}
                  >
                    {unaccounted}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function IndentEmptyState({ filtered }: { filtered: boolean }) {
  return (
    <div className="text-center py-12">
      <PackageOpen className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
      <p className="text-sm text-gray-500 dark:text-zinc-400">
        {filtered ? "No indents match these filters" : "No indents raised yet"}
      </p>
      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
        {filtered
          ? "Clear a filter to widen the search"
          : "A department store draws pharmacy stock by raising an indent"}
      </p>
    </div>
  );
}

/** What is still owed on a line: approved (or requested) minus issued. */
export const outstandingQty = (item: PharmacyIndentItem) =>
  Math.max(0, (item.approvedQty || item.requestedQty) - item.issuedQty);

/**
 * Issue stock against an indent.
 *
 * Every line defaults to what is still outstanding, because issuing the whole
 * remainder is the ordinary case and typing it again is friction. Lines with
 * nothing left to issue are shown but locked at zero rather than hidden, so a
 * partially-issued indent reads as a whole document rather than a shrinking
 * fragment of one.
 *
 * Batch is deliberately not offered here. FEFO picks it, exactly as it does on
 * the counter, and a therapy room drawing stock has no reason to override an
 * expiry order that exists to protect the patient it is drawn for.
 */
export function IssueIndentPanel({
  indent,
  onCancel,
  onSubmit,
  submitting,
}: {
  indent: PharmacyIndent;
  onCancel: () => void;
  onSubmit: (payload: {
    notes?: string;
    items: Array<{ indentItemId: string; qty: number }>;
  }) => void;
  submitting: boolean;
}) {
  const [quantities, setQuantities] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      indent.items.map((item) => [item.id, String(outstandingQty(item))]),
    ),
  );
  const [notes, setNotes] = useState("");

  const lines = useMemo(
    () =>
      indent.items.map((item) => {
        const outstanding = outstandingQty(item);
        const raw = quantities[item.id] ?? "";
        const qty = Number(raw);
        const valid =
          raw === "" ||
          (Number.isInteger(qty) && qty >= 0 && qty <= outstanding);
        return { item, outstanding, raw, qty: raw === "" ? 0 : qty, valid };
      }),
    [indent.items, quantities],
  );

  const anyInvalid = lines.some((line) => !line.valid);
  const totalToIssue = lines.reduce(
    (sum, line) => sum + (line.valid ? line.qty : 0),
    0,
  );
  const canSubmit = !anyInvalid && totalToIssue > 0 && !submitting;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800">
      <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-gray-100 dark:border-zinc-800">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            Issue against {indent.code}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            To {indent.departmentStore?.name ?? "the requesting store"}. Batches
            are picked by earliest expiry.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel"
          className="text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr>
              <th className="px-4 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Medicine
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Requested
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Already issued
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Outstanding
              </th>
              <th className="px-4 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                Issue now
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map(({ item, outstanding, raw, valid }) => (
              <tr
                key={item.id}
                className="border-t border-gray-100 dark:border-zinc-800"
              >
                <td className="px-4 py-2 text-xs text-gray-900 dark:text-zinc-100">
                  {item.medicineName}
                </td>
                <td className="px-4 py-2 text-xs text-right text-gray-600 dark:text-zinc-300 tabular-nums">
                  {item.requestedQty}
                </td>
                <td className="px-4 py-2 text-xs text-right text-gray-600 dark:text-zinc-300 tabular-nums">
                  {item.issuedQty}
                </td>
                <td className="px-4 py-2 text-xs text-right text-gray-900 dark:text-zinc-100 tabular-nums">
                  {outstanding}
                </td>
                <td className="px-4 py-2 text-right">
                  <input
                    type="number"
                    min={0}
                    max={outstanding}
                    disabled={outstanding === 0}
                    value={raw}
                    onChange={(event) =>
                      setQuantities((current) => ({
                        ...current,
                        [item.id]: event.target.value,
                      }))
                    }
                    className={`w-20 h-7 px-2 text-xs text-right border rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none tabular-nums disabled:opacity-40 ${
                      valid
                        ? "border-gray-200 dark:border-zinc-700 focus:border-[var(--brand-primary)]"
                        : "border-red-400 dark:border-red-500"
                    }`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-gray-100 dark:border-zinc-800">
        <div className="flex-1 min-w-[200px]">
          <input
            type="text"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Notes (optional)"
            className="w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          />
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            {anyInvalid ? (
              <span className="text-red-600 dark:text-red-400">
                A quantity exceeds what is outstanding.
              </span>
            ) : (
              <>
                Issuing{" "}
                <span className="text-gray-900 dark:text-zinc-100 tabular-nums">
                  {totalToIssue}
                </span>{" "}
                unit{totalToIssue === 1 ? "" : "s"}
              </>
            )}
          </span>
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                notes: notes.trim() || undefined,
                items: lines
                  .filter((line) => line.valid && line.qty > 0)
                  .map((line) => ({
                    indentItemId: line.item.id,
                    qty: line.qty,
                  })),
              })
            }
            className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
          >
            {submitting ? "Issuing…" : "Issue stock"}
          </button>
        </div>
      </div>
    </div>
  );
}
