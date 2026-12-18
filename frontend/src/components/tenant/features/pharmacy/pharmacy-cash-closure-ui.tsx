"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";

import {
  pharmacyService,
  PHARMACY_CASH_DENOMINATIONS,
  type PharmacyCashClosurePreview,
} from "@/services/pharmacy.service";

/**
 * Counting the drawer (§7).
 *
 * The day-end panel above this one has always told somebody to "count the
 * drawer against cash expected" and given them nowhere to write the answer.
 * That is the whole gap: an expected figure every evening, and no record of
 * what was actually there — which is why a shortfall is normally found weeks
 * later by an accountant rather than the same night by the person who was at
 * the counter.
 *
 * Counting by note rather than by total is the default here because it is how
 * a drawer is really counted, and because it catches what a typed total
 * cannot: ₹4,500 keyed as ₹5,400 is entirely plausible on a screen, while nine
 * five-hundreds adding to ₹5,400 is not.
 */

const inputClass =
  "h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]";

const inr = (value: number) =>
  `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export function CashClosurePanel({
  preview,
  canClose,
  onClosed,
}: {
  preview: PharmacyCashClosurePreview;
  canClose: boolean;
  onClosed: () => void | Promise<void>;
}) {
  const [byNote, setByNote] = useState(true);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [typedTotal, setTypedTotal] = useState("");
  const [banked, setBanked] = useState(String(preview.cashBanked || ""));
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [reopening, setReopening] = useState(false);

  const countedFromNotes = useMemo(
    () =>
      PHARMACY_CASH_DENOMINATIONS.reduce((sum, denomination) => {
        const pieces = Number(counts[String(denomination)] ?? 0);
        // A negative count of notes is not a thing, and letting it reduce a
        // total somebody is about to sign off is worse than ignoring it.
        return (
          sum +
          (Number.isFinite(pieces) ? Math.max(0, Math.trunc(pieces)) : 0) *
            denomination
        );
      }, 0),
    [counts],
  );

  const counted = byNote ? countedFromNotes : Number(typedTotal || 0);
  const bankedAmount = Number(banked || 0);

  /*
   * Recomputed locally only to show the person what they are about to record.
   * The server works out the figure that is stored, from inputs it froze
   * itself — a client that can submit its own variance can submit zero.
   */
  const expected =
    preview.openingFloat +
    preview.cashCollected -
    preview.cashRefunded -
    bankedAmount;
  const variance = Number((counted - expected).toFixed(2));
  const needsReason = Math.abs(variance) > preview.varianceTolerance;

  const canSubmit =
    canClose &&
    !preview.existing &&
    Number.isFinite(counted) &&
    counted >= 0 &&
    (!needsReason || reason.trim().length > 0) &&
    !saving;

  const close = async () => {
    setSaving(true);
    try {
      await pharmacyService.recordCashClosure({
        date: preview.businessDate,
        cashBanked: bankedAmount,
        ...(byNote
          ? {
              denominations: Object.fromEntries(
                PHARMACY_CASH_DENOMINATIONS.map((denomination) => [
                  String(denomination),
                  Math.max(
                    0,
                    Math.trunc(Number(counts[String(denomination)] ?? 0)) || 0,
                  ),
                ]),
              ),
            }
          : { countedCash: counted }),
        varianceReason: reason.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      toast.success(`${preview.businessDate} closed`);
      await onClosed();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not close the day",
      );
    } finally {
      setSaving(false);
    }
  };

  if (preview.existing) {
    const closure = preview.existing;
    return (
      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-700 dark:text-zinc-300">
            Day closed
          </p>
        </div>
        <div className="p-4 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Figure label="Opening float" value={inr(closure.openingFloat)} />
            <Figure label="Expected" value={inr(closure.expectedCash)} />
            <Figure label="Counted" value={inr(closure.countedCash)} />
            <Figure
              label={
                closure.varianceAmount === 0
                  ? "Balanced"
                  : closure.varianceAmount > 0
                    ? "Over"
                    : "Short"
              }
              value={inr(Math.abs(closure.varianceAmount))}
              color={closure.varianceAmount === 0 ? "#10b981" : "#ef4444"}
            />
          </div>
          {closure.varianceReason ? (
            <p className="text-xs text-gray-600 dark:text-zinc-300">
              <span style={{ fontWeight: 600 }}>What happened:</span>{" "}
              {closure.varianceReason}
            </p>
          ) : null}
          {canClose ? (
            <div className="flex flex-wrap items-end gap-2 pt-1">
              <label className="flex-1 min-w-[220px]">
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  {/* Never silent: quietly recounting a shortfall away is what
                      the register exists to make hard. */}
                  Reopen this day — say why
                </span>
                <input
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="Miscounted the 500s"
                  className={`mt-1 w-full ${inputClass}`}
                />
              </label>
              <button
                type="button"
                disabled={!reason.trim() || reopening}
                onClick={async () => {
                  setReopening(true);
                  try {
                    await pharmacyService.reopenCashClosure(
                      closure.id,
                      reason.trim(),
                    );
                    toast.success("Reopened — the original count is on record");
                    setReason("");
                    await onClosed();
                  } catch (error) {
                    toast.error(
                      error instanceof Error
                        ? error.message
                        : "Could not reopen the day",
                    );
                  } finally {
                    setReopening(false);
                  }
                }}
                className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 disabled:opacity-40"
              >
                {reopening ? "Reopening…" : "Reopen"}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-700 dark:text-zinc-300">
          Count the drawer
        </p>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={byNote}
            onChange={(event) => setByNote(event.target.checked)}
          />
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            Count by note
          </span>
        </label>
      </div>

      <div className="p-4 space-y-3">
        {preview.openingFloatIsAssumed ? (
          <div className="px-3 py-2 rounded-md border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30">
            <p className="text-xs text-amber-900 dark:text-amber-300">
              {/* A chain that never started and one that ended at nothing are
                  different situations; only one of them is worth a warning. */}
              {preview.note}
            </p>
          </div>
        ) : null}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Figure label="Opening float" value={inr(preview.openingFloat)} />
          <Figure label="Cash in" value={inr(preview.cashCollected)} />
          <Figure label="Refunds paid" value={inr(preview.cashRefunded)} />
          <label className="block">
            <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
              Banked / to safe
            </span>
            <input
              value={banked}
              onChange={(event) => setBanked(event.target.value)}
              inputMode="decimal"
              placeholder="0"
              className={`mt-1 w-full ${inputClass}`}
            />
          </label>
        </div>

        {byNote ? (
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {PHARMACY_CASH_DENOMINATIONS.map((denomination) => (
              <label key={denomination} className="block">
                <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  ₹{denomination}
                </span>
                <input
                  value={counts[String(denomination)] ?? ""}
                  onChange={(event) =>
                    setCounts((current) => ({
                      ...current,
                      [String(denomination)]: event.target.value,
                    }))
                  }
                  inputMode="numeric"
                  placeholder="0"
                  className={`mt-1 w-full ${inputClass} text-right tabular-nums`}
                />
              </label>
            ))}
          </div>
        ) : (
          <label className="block max-w-xs">
            <span className="text-xs text-gray-500 dark:text-zinc-400">
              Counted total
            </span>
            <input
              value={typedTotal}
              onChange={(event) => setTypedTotal(event.target.value)}
              inputMode="decimal"
              className={`mt-1 w-full ${inputClass} text-right tabular-nums`}
            />
          </label>
        )}

        <div className="grid grid-cols-3 gap-3">
          <Figure label="Expected" value={inr(expected)} />
          <Figure label="Counted" value={inr(counted)} />
          <Figure
            label={
              variance === 0 ? "Balanced" : variance > 0 ? "Over by" : "Short by"
            }
            value={inr(Math.abs(variance))}
            color={
              variance === 0
                ? "#10b981"
                : needsReason
                  ? "#ef4444"
                  : "#f59e0b"
            }
          />
        </div>

        {needsReason ? (
          <label className="block">
            <span className="text-xs text-red-600 dark:text-red-400">
              {/* The server refuses this too. A register of unexplained
                  differences is worse evidence than no register. */}
              The drawer is {variance > 0 ? "over" : "short"} by{" "}
              {inr(Math.abs(variance))}. What happened?
            </span>
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Gave change from the wrong tray; corrected"
              className={`mt-1 w-full ${inputClass} border-red-300 dark:border-red-900`}
            />
          </label>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <input
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Notes (optional)"
            className={`${inputClass} w-48`}
          />
          {canClose ? (
            <button
              type="button"
              disabled={!canSubmit}
              onClick={close}
              className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white disabled:opacity-50"
            >
              {saving ? "Closing…" : "Close the day"}
            </button>
          ) : null}
        </div>

        {!canClose ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400 text-right">
            You can read this closure but not record one.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Figure({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="px-3 py-2 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
        {label}
      </div>
      <div
        className="text-sm text-gray-900 dark:text-white tabular-nums"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
    </div>
  );
}
