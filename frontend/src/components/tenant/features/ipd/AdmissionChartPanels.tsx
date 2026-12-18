"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CircleDot, ClipboardList, Pill, ShieldAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type {
  MedicationAdministrationResponseDto,
  NursingNoteResponseDto,
} from "@/services/ipd-clinical.service";
import { doseTiming, MAR_REASON_LABELS, timingLabel } from "./ipd-orders.helpers";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const th = "text-left py-2 px-3 text-[0.625rem] text-gray-500 dark:text-zinc-500 uppercase tracking-wider";

function EmptyBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-gray-300 px-6 py-10 text-center dark:border-zinc-700">
      <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
        {title}
      </p>
      <p className="mx-auto mt-1 max-w-md text-xs text-gray-500 dark:text-zinc-400">{children}</p>
    </div>
  );
}

/** The medication chart: what is still due, then what has been given or held. */
export function MarPanel({
  doses,
  isLoading,
  onOpenNursingStation,
}: {
  doses: MedicationAdministrationResponseDto[] | null;
  isLoading: boolean;
  onOpenNursingStation?: () => void;
}) {
  const pending = (doses ?? [])
    .filter((d) => d.status === "Pending")
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
  const done = (doses ?? []).filter((d) => d.status !== "Pending");
  // Re-checked every minute so a dose turns "overdue" while the page is open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="px-4 py-4 md:px-6 md:py-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h3 className="mb-1 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Medications (MAR)
          </h3>
          <p className="text-xs text-gray-600 dark:text-zinc-400">Doses scheduled and charted for this admission.</p>
        </div>
        {onOpenNursingStation && (
          <Button size="sm" variant="outline" className="text-xs" onClick={onOpenNursingStation}>
            <ClipboardList className="mr-1 h-3.5 w-3.5" /> Chart at nursing station
          </Button>
        )}
      </div>
      {isLoading || doses === null ? (
        <p className="text-xs text-gray-500 dark:text-zinc-400">Loading medication chart...</p>
      ) : doses.length === 0 ? (
        <EmptyBox title="No doses scheduled">
          Doses are generated from the doctor&apos;s medicine orders. Place an order in the Orders tab and they appear here, with who gave them and when.
        </EmptyBox>
      ) : (
        <div className="space-y-6">
          {pending.length > 0 && (
            <div>
              <p className="mb-2 text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                Due ({pending.length})
              </p>
              <div className="space-y-1.5">
                {pending.map((dose) => {
                  const timing = doseTiming(dose.scheduledAt, now);
                  const overdue = timing === "overdue";
                  return (
                    <div
                      key={dose.id}
                      className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
                        overdue ? "border-red-200 bg-red-50/60 dark:border-red-900 dark:bg-red-950/20" : "border-gray-200 dark:border-zinc-800"
                      }`}
                    >
                      <CircleDot className={`h-3.5 w-3.5 shrink-0 ${overdue ? "text-red-500" : "text-blue-500"}`} />
                      <span className="flex-1 truncate text-sm text-gray-900 dark:text-white">
                        {dose.medicationName}
                        {dose.dose ? <span className="text-gray-500"> · {dose.dose}</span> : null}
                      </span>
                      {dose.isHighAlert && (
                        <span className="flex items-center gap-0.5 text-[0.625rem] text-amber-700 dark:text-amber-400">
                          <ShieldAlert className="h-3 w-3" />
                          {dose.secondCheckedByName ? "Checked" : "Needs check"}
                        </span>
                      )}
                      <span className="text-xs text-gray-500">{dose.route}</span>
                      <span className={`text-xs ${overdue ? "text-red-600 dark:text-red-400" : "text-gray-500"}`}>
                        {when(dose.scheduledAt)} · {timingLabel(dose.scheduledAt, now)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {done.length > 0 && (
            <div>
              <p className="mb-2 text-xs text-gray-500 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                Charted ({done.length})
              </p>
              <div className="-mx-4 overflow-x-auto md:-mx-6">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr className="border-y border-gray-200 dark:border-zinc-800">
                      <th className={th}>Medication</th>
                      <th className={th}>Route</th>
                      <th className={th}>Scheduled</th>
                      <th className={`${th} hidden md:table-cell`}>Charted by</th>
                      <th className={th}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {done.map((dose) => (
                      <tr key={dose.id} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50 dark:border-zinc-800/60 dark:hover:bg-zinc-900/40">
                        <td className="px-3 py-2.5">
                          <span className="flex items-center gap-2 text-sm text-gray-900 dark:text-white">
                            <Pill className="h-3.5 w-3.5 text-emerald-500" />
                            {dose.medicationName}
                            {dose.dose ? <span className="text-gray-500"> · {dose.dose}</span> : null}
                            {dose.isPrn && <span className="text-[0.625rem] text-gray-500">PRN</span>}
                          </span>
                          {dose.reasonCode && (
                            <span className="ml-5 block text-[0.6875rem] text-amber-700 dark:text-amber-400">
                              {MAR_REASON_LABELS[dose.reasonCode] ?? dose.reasonCode}
                            </span>
                          )}
                          {dose.notes && <span className="ml-5 block text-[0.6875rem] text-gray-500">{dose.notes}</span>}
                          {dose.secondCheckedByName && (
                            <span className="ml-5 block text-[0.6875rem] text-gray-500">Second check: {dose.secondCheckedByName}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-sm text-gray-700 dark:text-zinc-300">{dose.route}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-sm text-gray-500 dark:text-zinc-400">{when(dose.scheduledAt)}</td>
                        <td className="hidden whitespace-nowrap px-3 py-2.5 text-sm text-gray-700 dark:text-zinc-300 md:table-cell">
                          {dose.administeredByName ?? "—"}
                          {dose.administeredAt ? ` · ${when(dose.administeredAt)}` : ""}
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge
                            variant="outline"
                            className={`px-1.5 py-0 text-[0.625rem] ${
                              dose.status === "Administered"
                                ? "border-green-200 bg-green-500/10 text-green-600 dark:border-green-800 dark:text-green-400"
                                : "border-amber-200 bg-amber-500/10 text-amber-600 dark:border-amber-800 dark:text-amber-400"
                            }`}
                          >
                            {dose.status === "Administered" ? "Given" : dose.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Overview card: doses still due, soonest first. */
export function DueDosesSummary({ doses }: { doses: MedicationAdministrationResponseDto[] | null }) {
  const due = (doses ?? [])
    .filter((d) => d.status === "Pending")
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))
    .slice(0, 4);
  if (doses === null) return <p className="py-1 text-xs text-gray-400">Loading...</p>;
  if (due.length === 0) return <p className="py-1 text-xs text-gray-400 dark:text-zinc-500">No doses due.</p>;
  return (
    <div className="space-y-2">
      {due.map((dose) => (
        <div key={dose.id} className="flex items-center gap-2 py-1">
          <Pill className="h-3 w-3 shrink-0 text-emerald-500" />
          <span className="flex-1 truncate text-xs text-gray-700 dark:text-zinc-300">{dose.medicationName}</span>
          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{when(dose.scheduledAt)}</span>
        </div>
      ))}
    </div>
  );
}

/** Overview card: the latest nursing notes, high priority first. */
export function LatestNotesSummary({ notes }: { notes: NursingNoteResponseDto[] | null }) {
  if (notes === null) return <p className="py-1 text-xs text-gray-400">Loading...</p>;
  const latest = [...notes]
    .sort((a, b) => (a.priority === b.priority ? 0 : a.priority === "High" ? -1 : 1) || Date.parse(b.recordedAt) - Date.parse(a.recordedAt))
    .slice(0, 3);
  if (latest.length === 0) return <p className="py-1 text-xs text-gray-400 dark:text-zinc-500">No nursing notes yet.</p>;
  return (
    <div className="space-y-2">
      {latest.map((note) => (
        <div key={note.id} className="flex items-start gap-2 py-1">
          {note.priority === "High" ? (
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-red-500" />
          ) : (
            <CircleDot className="mt-0.5 h-3 w-3 shrink-0 text-blue-500" />
          )}
          <span className="flex-1 truncate text-xs text-gray-700 dark:text-zinc-300">{note.note}</span>
          <span className="shrink-0 text-[0.625rem] text-gray-400 dark:text-zinc-500">{when(note.recordedAt)}</span>
        </div>
      ))}
    </div>
  );
}
