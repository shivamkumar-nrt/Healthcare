"use client";

import {
  AlertTriangle,
  ClipboardCheck,
  Package,
  ShieldAlert,
  X,
} from "lucide-react";
import { useState } from "react";
import { type ColumnDef } from "@tanstack/react-table";
import { Card } from "@/components/ui/card";
import {
  PHARMACY_PURCHASE_RETURN_REASONS,
  PHARMACY_WRITE_OFF_REASONS,
  type PharmacyBatchRegisterRow,
  type PharmacyExpiryBucket,
  type PharmacyWriteOff,
  type PharmacyWriteOffReason,
} from "@/services/pharmacy.service";

/**
 * How each bucket reads on screen.
 *
 * `expired` is deliberately the strongest colour in the set: it is the only
 * bucket that is a compliance problem rather than a planning one.
 */
export const expiryBucketConfig: Record<
  PharmacyExpiryBucket,
  { label: string; short: string; color: string }
> = {
  expired: { label: "Expired", short: "Expired", color: "#ef4444" },
  within30: { label: "Expiring in 30 days", short: "≤ 30 days", color: "#f97316" },
  within60: { label: "Expiring in 60 days", short: "≤ 60 days", color: "#f59e0b" },
  within90: { label: "Expiring in 90 days", short: "≤ 90 days", color: "#eab308" },
  // Cosmeceuticals carry a 180-day near-expiry setting, so this is the one
  // bucket that category can appear in before it is already inside ninety.
  within180: {
    label: "Expiring in 180 days",
    short: "≤ 180 days",
    color: "#a3a30f",
  },
  healthy: { label: "Healthy", short: "Healthy", color: "#10b981" },
};

export const EXPIRY_BUCKET_ORDER: PharmacyExpiryBucket[] = [
  "expired",
  "within30",
  "within60",
  "within90",
  "within180",
  "healthy",
];

const batchStatusConfig: Record<string, { color: string }> = {
  Active: { color: "#10b981" },
  Quarantined: { color: "#f97316" },
  WrittenOff: { color: "#ef4444" },
};

export const formatExpiryDate = (iso: string) => {
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

/** "12 days left" / "expired 4 days ago" — the phrasing a shelf review uses. */
export const formatDaysToExpiry = (days: number) => {
  if (days > 0) return `${days} day${days === 1 ? "" : "s"} left`;
  if (days === 0) return "expires today";
  const ago = Math.abs(days);
  return `expired ${ago} day${ago === 1 ? "" : "s"} ago`;
};

export const formatInr = (value: number) =>
  "₹" +
  value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export function createBatchRegisterColumns({
  onWriteOff,
  onReturnToSupplier,
  canWriteOff,
  canReturn,
}: {
  onWriteOff: (batch: PharmacyBatchRegisterRow) => void;
  /**
   * Raise a debit note for this batch.
   *
   * The purchase-return register already told people to do this here — "raise
   * one from the batch itself in Batches & Expiry" — and the button it named
   * did not exist. A return could only be created through the API, so the
   * register, the supplier recovery report and the debit-note set-off on a
   * payment were all built against a document the product could not produce.
   */
  onReturnToSupplier: (batch: PharmacyBatchRegisterRow) => void;
  canWriteOff: boolean;
  canReturn: boolean;
}): ColumnDef<PharmacyBatchRegisterRow, unknown>[] {
  return [
    {
      accessorKey: "medicineName",
      header: "Medicine",
      cell: ({ row }) => {
        const batch = row.original;
        return (
          <div>
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 500 }}
            >
              {batch.medicineName}
              {batch.strength ? (
                <span className="text-gray-400 dark:text-zinc-500">
                  {" "}
                  {batch.strength}
                </span>
              ) : null}
            </p>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {batch.medicineCode}
              {batch.category ? ` · ${batch.category}` : ""}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "batchNo",
      header: "Batch",
      cell: ({ row }) => (
        <span className="text-xs text-gray-900 dark:text-zinc-100 whitespace-nowrap">
          {row.original.batchNo}
        </span>
      ),
    },
    {
      accessorKey: "expiryDate",
      header: "Expiry",
      cell: ({ row }) => {
        const batch = row.original;
        const cfg = expiryBucketConfig[batch.bucket];
        return (
          <div className="whitespace-nowrap">
            <p className="text-xs" style={{ color: cfg.color, fontWeight: 500 }}>
              {formatExpiryDate(batch.expiryDate)}
            </p>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              {formatDaysToExpiry(batch.daysToExpiry)}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "stockQty",
      header: "Qty",
      cell: ({ row }) => (
        <span className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
          {row.original.stockQty.toLocaleString("en-IN")}
        </span>
      ),
    },
    {
      accessorKey: "stockValue",
      header: "Value at cost",
      cell: ({ row }) => (
        <span className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums whitespace-nowrap">
          {formatInr(row.original.stockValue)}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const status = row.original.status;
        const cfg = batchStatusConfig[status] ?? { color: "#6b7280" };
        return (
          <span
            className="text-xs whitespace-nowrap"
            style={{ fontWeight: 500, color: cfg.color }}
          >
            {status === "WrittenOff" ? "Written off" : status}
          </span>
        );
      },
    },
    {
      accessorKey: "supplierName",
      header: "Supplier",
      cell: ({ row }) => {
        const batch = row.original;
        return (
          <div>
            <p className="text-xs text-gray-600 dark:text-zinc-300">
              {batch.supplierName ?? "—"}
            </p>
            {batch.supplierInvoiceNo ? (
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                Inv {batch.supplierInvoiceNo}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "writeOff",
      header: "",
      enableSorting: false,
      cell: ({ row }) => {
        const batch = row.original;
        // A batch already written off has nothing left to book, and one with
        // no stock has nothing to lose. Offering the action on either would be
        // an invitation to an error the server would then have to refuse.
        if (batch.status === "WrittenOff" || batch.stockQty <= 0) return null;
        // Without either permission there is nothing this user may do here.
        if (!canReturn && !canWriteOff) return null;

        return (
          <div className="flex justify-end gap-1.5">
            {canReturn ? (
              <button
                type="button"
                // Nothing to send back if the shelf is empty, and no supplier to
                // send it to if the batch never recorded one.
                disabled={batch.stockQty <= 0 || !batch.supplierId}
                title={
                  batch.supplierId
                    ? "Raise a debit note to the supplier"
                    : "This batch has no supplier on record"
                }
                onClick={() => onReturnToSupplier(batch)}
                className="h-7 px-2.5 text-[0.6875rem] rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                Return to supplier
              </button>
            ) : null}
            {canWriteOff ? (
              <button
                type="button"
                onClick={() => onWriteOff(batch)}
                className="h-7 px-2.5 text-[0.6875rem] rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                Write off
              </button>
            ) : null}
          </div>
        );
      },
    },
  ];
}

export function BatchRegisterMobileCard({
  batch,
}: {
  batch: PharmacyBatchRegisterRow;
}) {
  const cfg = expiryBucketConfig[batch.bucket];

  return (
    <Card className="p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p
            className="text-sm text-gray-900 dark:text-white truncate"
            style={{ fontWeight: 500 }}
          >
            {batch.medicineName}
            {batch.strength ? (
              <span className="text-gray-400 dark:text-zinc-500">
                {" "}
                {batch.strength}
              </span>
            ) : null}
          </p>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
            {batch.medicineCode} · Batch {batch.batchNo}
          </p>
        </div>
        <span
          className="text-[0.625rem] px-1.5 py-0.5 rounded shrink-0"
          style={{ color: cfg.color, backgroundColor: `${cfg.color}1a` }}
        >
          {cfg.short}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 mt-3">
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Expiry
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100">
            {formatExpiryDate(batch.expiryDate)}
          </p>
          <p className="text-[0.625rem]" style={{ color: cfg.color }}>
            {formatDaysToExpiry(batch.daysToExpiry)}
          </p>
        </div>
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Qty
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
            {batch.stockQty.toLocaleString("en-IN")}
          </p>
        </div>
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Value at cost
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
            {formatInr(batch.stockValue)}
          </p>
        </div>
      </div>
    </Card>
  );
}

export function BatchRegisterEmptyState({
  filtered,
}: {
  filtered: boolean;
}) {
  return (
    <div className="text-center py-12">
      <Package className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
      <p className="text-sm text-gray-500 dark:text-zinc-400">
        {filtered ? "No batches match these filters" : "No batches on file"}
      </p>
      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
        {filtered
          ? "Clear a filter to widen the search"
          : "Batches appear here as stock is received"}
      </p>
    </div>
  );
}

/**
 * Shown only when expired stock is still sitting in Active status.
 *
 * The point is that this is actionable, not decorative: expired stock left
 * Active is sellable stock, and the quarantine run is one click away.
 */
export function ExpiredStockNotice({
  batchCount,
  stockValue,
  onQuarantine,
  running,
  canQuarantine,
}: {
  batchCount: number;
  stockValue: number;
  onQuarantine: () => void;
  running: boolean;
  canQuarantine: boolean;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-4 py-3 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-900/20">
      <ShieldAlert className="w-5 h-5 text-red-500 shrink-0" />
      <div className="flex-1 min-w-0">
        <p
          className="text-sm text-red-700 dark:text-red-300"
          style={{ fontWeight: 500 }}
        >
          {batchCount} expired {batchCount === 1 ? "batch is" : "batches are"}{" "}
          still sellable
        </p>
        <p className="text-xs text-red-600/80 dark:text-red-400/80">
          {formatInr(stockValue)} at cost. Quarantining takes them off the
          counter; it does not write them off.
        </p>
      </div>
      {canQuarantine ? (
        <button
          type="button"
          onClick={onQuarantine}
          disabled={running}
          className="h-8 px-3 text-xs rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
        >
          {running ? "Quarantining…" : "Quarantine expired"}
        </button>
      ) : null}
    </div>
  );
}

export function TruncationNotice({ shown, total }: { shown: number; total: number }) {
  return (
    <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20">
      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
      <p className="text-xs text-amber-700 dark:text-amber-300">
        Showing {shown.toLocaleString("en-IN")} of{" "}
        {total.toLocaleString("en-IN")} batches. The totals above count all of
        them — narrow the filters to see the rest.
      </p>
    </div>
  );
}

/* ─────────────────────────── write-offs ─────────────────────────── */

const writeOffStatusConfig: Record<string, { color: string; label: string }> = {
  Pending: { color: "#f59e0b", label: "Pending" },
  Approved: { color: "#10b981", label: "Approved" },
  Rejected: { color: "#6b7280", label: "Rejected" },
};

export const formatWriteOffMoment = (iso: string | null) => {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export function createWriteOffColumns({
  onDecide,
  canDecide,
  decidingId,
  currentUserId,
}: {
  onDecide: (writeOff: PharmacyWriteOff, approve: boolean) => void;
  canDecide: boolean;
  decidingId: string | null;
  currentUserId: string | null;
}): ColumnDef<PharmacyWriteOff, unknown>[] {
  return [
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
      accessorKey: "medicineName",
      header: "Medicine",
      cell: ({ row }) => {
        const writeOff = row.original;
        return (
          <div>
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 500 }}
            >
              {writeOff.medicineName}
            </p>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              Batch {writeOff.batchNo}
              {writeOff.expiryDate
                ? ` · exp ${formatExpiryDate(writeOff.expiryDate)}`
                : ""}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "quantity",
      header: "Qty",
      cell: ({ row }) => (
        <span className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
          {row.original.quantity.toLocaleString("en-IN")}
        </span>
      ),
    },
    {
      accessorKey: "totalCost",
      header: "Loss at cost",
      cell: ({ row }) => (
        <span className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums whitespace-nowrap">
          {formatInr(row.original.totalCost)}
        </span>
      ),
    },
    {
      accessorKey: "reason",
      header: "Reason",
      cell: ({ row }) => (
        <span className="text-xs text-gray-600 dark:text-zinc-300">
          {row.original.reason}
        </span>
      ),
    },
    {
      accessorKey: "requestedByName",
      header: "Raised by",
      cell: ({ row }) => {
        const writeOff = row.original;
        return (
          <div>
            <p className="text-xs text-gray-600 dark:text-zinc-300">
              {writeOff.requestedByName ?? "—"}
            </p>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 whitespace-nowrap">
              {formatWriteOffMoment(writeOff.requestedAt)}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const writeOff = row.original;
        const cfg = writeOffStatusConfig[writeOff.status] ?? {
          color: "#6b7280",
          label: writeOff.status,
        };
        return (
          <div>
            <span
              className="text-xs whitespace-nowrap"
              style={{ fontWeight: 500, color: cfg.color }}
            >
              {cfg.label}
            </span>
            {writeOff.status !== "Pending" && writeOff.approvedByName ? (
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                by {writeOff.approvedByName}
              </p>
            ) : null}
            {writeOff.rejectionReason ? (
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {writeOff.rejectionReason}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "decide",
      header: "",
      enableSorting: false,
      cell: ({ row }) => {
        const writeOff = row.original;
        if (writeOff.status !== "Pending") return null;
        // Approve/Reject answer to POST /write-offs/:id/decide; a user who
        // may not decide sees no buttons at all.
        if (!canDecide) return null;

        // The server refuses a decision taken by the person who raised it. The
        // buttons say so rather than letting the click fail — a control one
        // person can complete end to end is not a control.
        const ownRequest =
          currentUserId !== null &&
          writeOff.requestedByUserId === currentUserId;
        const busy = decidingId === writeOff.id;

        if (ownRequest) {
          return (
            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 whitespace-nowrap">
              Yours — needs another approver
            </span>
          );
        }

        return (
          <div className="flex items-center gap-1.5 justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(writeOff, true)}
              className="h-7 px-2.5 text-[0.6875rem] rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              Approve
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(writeOff, false)}
              className="h-7 px-2.5 text-[0.6875rem] rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              Reject
            </button>
          </div>
        );
      },
    },
  ];
}

export function WriteOffMobileCard({
  writeOff,
  onDecide,
  canDecide,
  decidingId,
  currentUserId,
}: {
  writeOff: PharmacyWriteOff;
  onDecide: (writeOff: PharmacyWriteOff, approve: boolean) => void;
  canDecide: boolean;
  decidingId: string | null;
  currentUserId: string | null;
}) {
  const cfg = writeOffStatusConfig[writeOff.status] ?? {
    color: "#6b7280",
    label: writeOff.status,
  };
  const ownRequest =
    currentUserId !== null && writeOff.requestedByUserId === currentUserId;
  const busy = decidingId === writeOff.id;

  return (
    <Card className="p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p
            className="text-sm text-gray-900 dark:text-white truncate"
            style={{ fontWeight: 500 }}
          >
            {writeOff.medicineName}
          </p>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
            {writeOff.code} · Batch {writeOff.batchNo}
          </p>
        </div>
        <span
          className="text-[0.625rem] px-1.5 py-0.5 rounded shrink-0"
          style={{ color: cfg.color, backgroundColor: `${cfg.color}1a` }}
        >
          {cfg.label}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 mt-3">
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Qty
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
            {writeOff.quantity.toLocaleString("en-IN")}
          </p>
        </div>
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Loss at cost
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100 tabular-nums">
            {formatInr(writeOff.totalCost)}
          </p>
        </div>
        <div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider">
            Reason
          </p>
          <p className="text-xs text-gray-900 dark:text-zinc-100">
            {writeOff.reason}
          </p>
        </div>
      </div>

      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-2">
        Raised by {writeOff.requestedByName ?? "—"} ·{" "}
        {formatWriteOffMoment(writeOff.requestedAt)}
      </p>

      {writeOff.status === "Pending" && canDecide ? (
        ownRequest ? (
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-2">
            Yours — needs another approver
          </p>
        ) : (
          <div className="flex items-center gap-1.5 mt-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(writeOff, true)}
              className="flex-1 h-7 text-[0.6875rem] rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Approve
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => onDecide(writeOff, false)}
              className="flex-1 h-7 text-[0.6875rem] rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Reject
            </button>
          </div>
        )
      ) : null}
    </Card>
  );
}

export function WriteOffEmptyState({ status }: { status: string }) {
  return (
    <div className="text-center py-12">
      <ClipboardCheck className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
      <p className="text-sm text-gray-500 dark:text-zinc-400">
        {status === "Pending"
          ? "Nothing waiting for approval"
          : "No write-offs found"}
      </p>
      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
        Write-offs are raised against a batch and take a second person to approve
      </p>
    </div>
  );
}

/**
 * Raise a write-off against one batch.
 *
 * Quantity defaults to the whole batch, because the overwhelmingly common case
 * is writing off everything that expired — but it stays editable, since a
 * partial breakage is a real thing. The reason defaults from the batch state
 * rather than to a blank: an expired batch is almost always being written off
 * for exactly that reason, and pre-selecting it removes the step people skip.
 */
/**
 * Raise a debit note against the supplier (§2).
 *
 * A return to a distributor is a GST document, so the quantity and the rate
 * both matter: the rate defaults to what the batch actually cost, because a
 * return is a reversal of a purchase and not a fresh negotiation. It can still
 * be edited for the case a distributor credits at a different rate — but the
 * default is the honest one.
 *
 * Raising the note takes the stock off the shelf immediately, and the note
 * starts life unsettled: whether the supplier's credit ever lands is a
 * separate fact, tracked on the purchase-return register.
 */
export function ReturnToSupplierDialog({
  batch,
  onCancel,
  onSubmit,
  submitting,
}: {
  batch: PharmacyBatchRegisterRow;
  onCancel: () => void;
  onSubmit: (payload: {
    qty: number;
    reason: (typeof PHARMACY_PURCHASE_RETURN_REASONS)[number];
    unitPrice: number;
    notes?: string;
  }) => void;
  submitting: boolean;
}) {
  const [qty, setQty] = useState(String(batch.stockQty));
  const [reason, setReason] = useState<
    (typeof PHARMACY_PURCHASE_RETURN_REASONS)[number]
  >(batch.bucket === "expired" ? "Expired" : "Damaged");
  const [unitPrice, setUnitPrice] = useState(String(batch.purchasePrice));
  const [notes, setNotes] = useState("");

  const parsedQty = Number(qty);
  const parsedPrice = Number(unitPrice);
  const qtyValid =
    Number.isFinite(parsedQty) &&
    parsedQty > 0 &&
    parsedQty <= batch.stockQty;
  const priceValid = Number.isFinite(parsedPrice) && parsedPrice >= 0;
  const canSubmit = qtyValid && priceValid && !submitting;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4 mb-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            Return {batch.medicineName} to {batch.supplierName ?? "the supplier"}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            Batch {batch.batchNo} · {batch.stockQty} on hand · expires{" "}
            {batch.expiryDate}
            {batch.supplierInvoiceNo ? ` · invoice ${batch.supplierInvoiceNo}` : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel"
          className="text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
        >
          ×
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 mt-3">
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Quantity
          </span>
          <input
            type="number"
            min={1}
            max={batch.stockQty}
            value={qty}
            onChange={(event) => setQty(event.target.value)}
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          />
        </label>
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Reason
          </span>
          <select
            value={reason}
            onChange={(event) =>
              setReason(
                event.target
                  .value as (typeof PHARMACY_PURCHASE_RETURN_REASONS)[number],
              )
            }
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          >
            {PHARMACY_PURCHASE_RETURN_REASONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Rate per unit
          </span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={unitPrice}
            onChange={(event) => setUnitPrice(event.target.value)}
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {!qtyValid ? (
            <span className="text-red-600 dark:text-red-400">
              Enter between 1 and {batch.stockQty} units.
            </span>
          ) : (
            <>
              {/* Said plainly: the goods go now, the money is a separate
                  question the register keeps asking. */}
              Debit note for{" "}
              <span style={{ fontWeight: 600 }}>
                {formatInr(parsedQty * (priceValid ? parsedPrice : 0))}
              </span>{" "}
              before tax. The stock leaves now; whether the credit arrives is
              tracked on Purchase Returns.
            </>
          )}
        </p>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Notes (optional)"
            className="h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none w-44"
          />
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                qty: parsedQty,
                reason,
                unitPrice: parsedPrice,
                notes: notes.trim() || undefined,
              })
            }
            className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white disabled:opacity-50"
          >
            {submitting ? "Raising…" : "Raise debit note"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function RaiseWriteOffDialog({
  batch,
  onCancel,
  onSubmit,
  submitting,
}: {
  batch: PharmacyBatchRegisterRow;
  onCancel: () => void;
  onSubmit: (payload: {
    quantity: number;
    reason: PharmacyWriteOffReason;
    notes?: string;
  }) => void;
  submitting: boolean;
}) {
  const [quantity, setQuantity] = useState(String(batch.stockQty));
  const [reason, setReason] = useState<PharmacyWriteOffReason>(
    batch.bucket === "expired" ? "Expired" : "Damaged",
  );
  const [notes, setNotes] = useState("");

  const parsedQty = Number(quantity);
  const qtyValid =
    Number.isInteger(parsedQty) && parsedQty > 0 && parsedQty <= batch.stockQty;
  const loss = qtyValid ? parsedQty * batch.purchasePrice : 0;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            Write off {batch.medicineName}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            Batch {batch.batchNo} · expires {formatExpiryDate(batch.expiryDate)}{" "}
            · {batch.stockQty} in stock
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

      <div className="grid gap-3 sm:grid-cols-3 mt-3">
        <label className="block">
          <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
            Quantity
          </span>
          <input
            type="number"
            min={1}
            max={batch.stockQty}
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          />
        </label>

        <label className="block">
          <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
            Reason
          </span>
          <select
            value={reason}
            onChange={(event) =>
              setReason(event.target.value as PharmacyWriteOffReason)
            }
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          >
            {PHARMACY_WRITE_OFF_REASONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
            Notes
          </span>
          <input
            type="text"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Optional"
            className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {qtyValid ? (
            <>
              Books a loss of{" "}
              <span className="text-gray-900 dark:text-zinc-100">
                {formatInr(loss)}
              </span>{" "}
              at cost, once a second person approves it.
            </>
          ) : (
            <span className="text-red-600 dark:text-red-400">
              Quantity must be a whole number between 1 and {batch.stockQty}.
            </span>
          )}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!qtyValid || submitting}
            onClick={() =>
              onSubmit({
                quantity: parsedQty,
                reason,
                notes: notes.trim() || undefined,
              })
            }
            className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
          >
            {submitting ? "Raising…" : "Raise for approval"}
          </button>
        </div>
      </div>
    </div>
  );
}
