"use client";

import type { IpdBedStays } from "@/services/ipd-admissions.service";
import { formatRupees } from "./bed-board.helpers";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/**
 * The beds an admission has been on, with days and charges. Every calendar day
 * is charged once; on a transfer day the new bed's rate applies.
 */
export function BedStaysTable({
  stays,
  compact = false,
}: {
  stays: IpdBedStays;
  compact?: boolean;
}) {
  if (stays.stays.length === 0) {
    return <p className="text-xs text-gray-500 dark:text-zinc-400">No bed history yet.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
      <table className="w-full text-xs">
        <thead className="bg-gray-50 text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Bed</th>
            {!compact && <th className="px-3 py-2 text-left font-medium">From → To</th>}
            <th className="px-3 py-2 text-right font-medium">Rate/day</th>
            <th className="px-3 py-2 text-right font-medium">Days</th>
            <th className="px-3 py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
          {stays.stays.map((stay) => (
            <tr key={stay.id} className="text-gray-700 dark:text-zinc-300">
              <td className="px-3 py-2">
                <div className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {stay.wardName ?? "-"} / {stay.bedNumber}
                </div>
                <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                  {stay.roomName}
                  {stay.startReason === "Transfer" && stay.notes ? ` · ${stay.notes}` : ""}
                </div>
              </td>
              {!compact && (
                <td className="whitespace-nowrap px-3 py-2">
                  {fmt(stay.allocatedAt)} → {stay.releasedAt ? fmt(stay.releasedAt) : "now"}
                </td>
              )}
              <td className="whitespace-nowrap px-3 py-2 text-right">{formatRupees(stay.ratePerDay)}</td>
              <td className="px-3 py-2 text-right">{stay.days}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right" style={{ fontWeight: 500 }}>
                {formatRupees(stay.amount)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-gray-50 dark:bg-zinc-900">
          <tr className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            <td className="px-3 py-2" colSpan={compact ? 2 : 3}>
              Total bed charges
            </td>
            <td className="px-3 py-2 text-right">{stays.totalDays}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right">{formatRupees(stays.totalAmount)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
