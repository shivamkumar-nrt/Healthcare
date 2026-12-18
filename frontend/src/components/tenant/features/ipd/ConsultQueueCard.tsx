"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Clock, Loader2, RefreshCw, Stethoscope } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { ipdConsultsService, type ConsultRequest } from "@/services/ipd-consults.service";
import { consultStatusLabel, consultTone, formatWait } from "./consults.helpers";
import { CONSULT_TONE_CLASS } from "./ConsultsPanel";

/**
 * "Consults for you" on the IPD dashboard (BR-05.4): what this doctor has been
 * asked, by name or through their department, in working order - late first,
 * then urgency, then oldest. The server orders it; this only shows it.
 *
 * Opening a row goes to the patient's Consults tab, where it is answered, so
 * there is one place a consult is worked rather than two.
 */
export function ConsultQueueCard() {
  const { navigateTo, activeBranch } = useTenantDashboardContext();
  const [rows, setRows] = useState<ConsultRequest[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await ipdConsultsService.queue("mine"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load your consults.");
    } finally {
      setLoading(false);
    }
    // The queue is branch scoped on the server; reload when the branch changes.
  }, [activeBranch?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load();
  }, [load]);

  const late = rows.filter((r) => r.isOverdue).length;

  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
            <Stethoscope className="h-4 w-4 text-sky-600" />
            Consults for you
            {rows.length > 0 ? (
              <Badge variant="outline" className="ml-1">
                {rows.length}
              </Badge>
            ) : null}
          </h3>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            {late > 0
              ? `${late} past the time they were needed by`
              : "Asked of you or your department"}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="h-4 w-4" />
          <span className="sr-only">Refresh</span>
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      ) : rows.length === 0 ? (
        <p className="py-4 text-center text-sm text-gray-500">Nothing waiting for you.</p>
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-zinc-800">
          {rows.slice(0, 8).map((row) => {
            const tone = consultTone(row);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => navigateTo(`/ipd/admissions/${row.admissionId}?tab=consults`)}
                  className="flex w-full items-start gap-3 py-2.5 text-left hover:bg-gray-50 dark:hover:bg-zinc-900"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-gray-900 dark:text-white">
                        {row.patientName}
                      </span>
                      <span className="text-xs text-gray-500">
                        {[row.admissionNumber, row.wardName, row.bedNumber].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                    <p className="truncate text-xs text-gray-600 dark:text-zinc-400">{row.reason}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-[0.6875rem] text-gray-500">
                      <Clock className="h-3 w-3" />
                      {row.requestedByName} · waiting {formatWait(row.waitingMinutes)} ·{" "}
                      {consultStatusLabel(row)}
                    </p>
                  </div>
                  <Badge variant="outline" className={CONSULT_TONE_CLASS[tone]}>
                    {tone === "late" ? "Late" : row.urgency}
                  </Badge>
                  <ChevronRight className="mt-1 h-4 w-4 text-gray-400" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
