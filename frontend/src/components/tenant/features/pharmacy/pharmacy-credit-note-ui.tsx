"use client";

import { useMemo, useState } from "react";

import type {
  PharmacyPosSale,
  PharmacyPosSaleItem,
} from "@/services/pharmacy.service";

/**
 * Taking goods back from a patient (§5).
 *
 * A sale return is a GST credit note, and until now it could only be created
 * through the API — there was no button anywhere in the product. So the credit
 * note register, the refund tracking and the "Refunds due" report were all
 * built against a document nobody could raise, which is why that report was
 * permanently empty.
 *
 * The screen is deliberately line-by-line rather than a whole-bill button: a
 * patient bringing one strip of four back is the ordinary case, and a form
 * that can only reverse the entire bill pushes people into reversing too much
 * and re-selling the difference.
 */

const inputClass =
  "h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]";

const inr = (value: number) =>
  `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export function RaiseCreditNoteDialog({
  sale,
  onCancel,
  onSubmit,
  submitting,
}: {
  sale: PharmacyPosSale;
  onCancel: () => void;
  onSubmit: (payload: {
    items: Array<{ saleItemId: string; qty: number }>;
    reason?: string;
    refundMethod?: string;
    notes?: string;
  }) => void;
  submitting: boolean;
}) {
  const items: PharmacyPosSaleItem[] = sale.items ?? [];
  const [qty, setQty] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  /**
   * Empty means nobody has been paid yet.
   *
   * Naming a method records the money as handed back at the counter — the
   * ordinary case. Leaving it blank records a note that is still owed, which
   * is what puts it on Refunds due. The default is blank on purpose: assuming
   * the money moved is the mistake this whole flow exists to stop.
   */
  const [refundMethod, setRefundMethod] = useState("");
  const [notes, setNotes] = useState("");

  const lines = useMemo(
    () =>
      items
        .map((item) => {
          const requested = Number(qty[item.id] ?? 0);
          const valid =
            Number.isFinite(requested) && requested > 0 && requested <= item.qty;
          return { item, requested, valid };
        })
        .filter((line) => Number(qty[line.item.id] ?? 0) > 0),
    [items, qty],
  );

  const anyInvalid = lines.some((line) => !line.valid);
  const estimated = lines
    .filter((line) => line.valid)
    .reduce(
      (sum, line) =>
        sum + (Number(line.item.totalAmount) / Number(line.item.qty)) * line.requested,
      0,
    );

  const canSubmit = lines.length > 0 && !anyInvalid && !submitting;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4 mb-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            Return against {sale.code}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            {sale.customerName} · {inr(Number(sale.totalAmount ?? 0))} ·{" "}
            {items.length} line{items.length === 1 ? "" : "s"}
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

      {items.length === 0 ? (
        <p className="text-xs text-gray-500 dark:text-zinc-400 mt-3">
          This bill has no lines to return.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-md border border-gray-200 dark:border-zinc-800 max-h-56">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                  Item
                </th>
                <th className="px-3 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                  Sold
                </th>
                <th className="px-3 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                  Value
                </th>
                <th className="px-3 py-2 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                  Return
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const requested = Number(qty[item.id] ?? 0);
                const tooMany = requested > item.qty;
                return (
                  <tr
                    key={item.id}
                    className="border-t border-gray-100 dark:border-zinc-800"
                  >
                    <td className="px-3 py-2 text-xs text-gray-700 dark:text-zinc-300">
                      {item.medicineName}
                      {item.strength ? ` ${item.strength}` : ""}
                    </td>
                    <td className="px-3 py-2 text-xs text-right tabular-nums text-gray-700 dark:text-zinc-300">
                      {item.qty}
                    </td>
                    <td className="px-3 py-2 text-xs text-right tabular-nums text-gray-700 dark:text-zinc-300">
                      {inr(Number(item.totalAmount ?? 0))}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        max={item.qty}
                        value={qty[item.id] ?? ""}
                        onChange={(event) =>
                          setQty((current) => ({
                            ...current,
                            [item.id]: event.target.value,
                          }))
                        }
                        className={`w-20 text-right tabular-nums ${inputClass} ${
                          tooMany ? "border-red-400 dark:border-red-800" : ""
                        }`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3 mt-3">
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Reason
          </span>
          <input
            type="text"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Wrong strength dispensed"
            className={`mt-1 w-full ${inputClass}`}
          />
        </label>
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Refund paid now?
          </span>
          <select
            value={refundMethod}
            onChange={(event) => setRefundMethod(event.target.value)}
            className={`mt-1 w-full ${inputClass}`}
          >
            <option value="">Not paid yet — owed to the patient</option>
            <option value="Cash">Cash</option>
            <option value="UPI">UPI</option>
            <option value="Card">Card</option>
            <option value="Adjusted">Adjusted against a bill</option>
          </select>
        </label>
        <label className="block">
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Notes
          </span>
          <input
            type="text"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className={`mt-1 w-full ${inputClass}`}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {anyInvalid ? (
            <span className="text-red-600 dark:text-red-400">
              A line cannot return more than was sold on it.
            </span>
          ) : lines.length === 0 ? (
            "Enter how many of each line are coming back."
          ) : (
            <>
              About <span style={{ fontWeight: 600 }}>{inr(estimated)}</span>{" "}
              across {lines.length} line{lines.length === 1 ? "" : "s"}.{" "}
              {refundMethod
                ? "Recorded as refunded at the counter."
                : /* The whole point of leaving it blank. */
                  "Recorded as owed — it will appear on Refunds due until it is paid."}
            </>
          )}
        </p>
        <div className="flex items-center gap-2">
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
                items: lines.map((line) => ({
                  saleItemId: line.item.id,
                  qty: line.requested,
                })),
                reason: reason.trim() || undefined,
                refundMethod: refundMethod || undefined,
                notes: notes.trim() || undefined,
              })
            }
            className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white disabled:opacity-50"
          >
            {submitting ? "Raising…" : "Raise credit note"}
          </button>
        </div>
      </div>
    </div>
  );
}
