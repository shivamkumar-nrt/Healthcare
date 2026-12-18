"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  appointmentsService,
  type PrescriptionFulfilment,
} from "@/services/appointments.service";
import {
  dispenseStatusBadgeClass,
  summarisePrescriptionFulfilment,
} from "../prescription-fulfilment.helpers";

/**
 * What the pharmacy has done with a signed prescription, shown to the doctor
 * under the medicines they wrote. Silent on failure: a consultation with no
 * prescription answers 404 and a user without the permission answers 403, and
 * neither is something the doctor needs to be told about here.
 */
export function PrescriptionFulfilmentPanel({
  appointmentId,
  refreshKey = 0,
}: {
  appointmentId: string;
  /** Bump after a save so the panel re-reads what the pharmacy now holds. */
  refreshKey?: number;
}) {
  // Kept with the consultation it belongs to, so switching patient never shows
  // the previous patient's dispensing while the next one loads.
  const [loaded, setLoaded] = useState<{
    appointmentId: string;
    data: PrescriptionFulfilment | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    appointmentsService
      .getAppointmentPrescriptionFulfilment(appointmentId)
      .then((data) => {
        if (active) setLoaded({ appointmentId, data: data ?? null });
      })
      .catch(() => {
        if (active) setLoaded({ appointmentId, data: null });
      });
    return () => {
      active = false;
    };
  }, [appointmentId, refreshKey]);

  const fulfilment = loaded?.appointmentId === appointmentId ? loaded.data : null;
  if (!fulfilment || fulfilment.lines.length === 0) {
    return null;
  }

  const { lines, otherSubstitutions } = summarisePrescriptionFulfilment(fulfilment);

  return (
    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
      <div className="px-4 py-2.5 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50 flex items-center justify-between rounded-t-lg">
        <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
          Pharmacy
        </span>
        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${dispenseStatusBadgeClass(fulfilment.status)}`}>
          {fulfilment.status}
        </Badge>
      </div>
      <div className="divide-y divide-gray-100 dark:divide-zinc-800">
        {lines.map((line) => (
          <div key={line.id} className="px-4 py-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-gray-600 dark:text-zinc-300" style={{ fontWeight: 500 }}>{line.medication}</span>
              <span className={`text-[0.6875rem] ${line.notStocked ? "text-amber-600 dark:text-amber-400" : "text-gray-400 dark:text-zinc-500"}`}>
                {line.progress}
              </span>
              {line.refills && (
                <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">· {line.refills}</span>
              )}
            </div>
            {line.substitutions.map((note) => (
              <p key={note} className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-1 italic">{note}</p>
            ))}
          </div>
        ))}
        {otherSubstitutions.length > 0 && (
          <div className="px-4 py-3">
            {otherSubstitutions.map((note) => (
              <p key={note} className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 italic">{note}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
