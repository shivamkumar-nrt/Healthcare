"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { ipdOtService, type OtCase } from "@/services/ipd-ot.service";
import { OtCaseDialog } from "./OtCaseDialog";
import { ScheduleOtDialog } from "./ScheduleOtDialog";
import { STATUS_LABELS } from "./ot.helpers";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** The surgeries of one admission, with booking and the case record. */
export function AdmissionSurgeryPanel({ admissionId, isActive }: { admissionId: string; isActive: boolean }) {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canSchedule = !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:ipd.ot:schedule");
  const [cases, setCases] = useState<OtCase[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [booking, setBooking] = useState(false);
  const [openCase, setOpenCase] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setCases(await ipdOtService.forAdmission(admissionId));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (failed && !cases) {
    return (
      <div className="px-4 py-6 md:px-6">
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Could not load surgeries. Try again
        </Button>
      </div>
    );
  }
  if (!cases) {
    return (
      <p className="flex items-center gap-2 px-4 py-6 text-xs text-gray-500 dark:text-zinc-400 md:px-6">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading...
      </p>
    );
  }

  return (
    <div className="space-y-4 px-4 py-4 md:px-6 md:py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-gray-600 dark:text-zinc-400">Surgeries booked for this patient, with their checklists and records.</p>
        {canSchedule && isActive && (
          <Button size="sm" onClick={() => setBooking(true)} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Book surgery
          </Button>
        )}
      </div>
      {cases.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 px-6 py-10 text-center text-xs text-gray-500 dark:border-zinc-700 dark:text-zinc-400">
          No surgery has been booked for this admission.
        </div>
      ) : (
        <ul className="space-y-2">
          {cases.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => setOpenCase(item.id)} className="w-full rounded-lg border border-gray-200 p-3 text-left hover:border-gray-400 dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {item.procedureName}
                  </span>
                  <span className="text-xs text-gray-500 dark:text-zinc-400">{STATUS_LABELS[item.status]}</span>
                </div>
                <div className="text-xs text-gray-600 dark:text-zinc-400">
                  {item.roomName} · {when(item.scheduledStart)}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {booking && (
        <ScheduleOtDialog
          open
          admissionId={admissionId}
          onClose={() => setBooking(false)}
          onSaved={() => {
            setBooking(false);
            void load();
          }}
        />
      )}
      {openCase && <OtCaseDialog caseId={openCase} open onClose={() => setOpenCase(null)} onChanged={() => void load()} />}
    </div>
  );
}
