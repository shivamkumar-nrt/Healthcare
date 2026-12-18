"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { ipdOtService, OT_ROLE_LABELS, type OtCase, type OtRoom } from "@/services/ipd-ot.service";
import { OtCaseDialog } from "./OtCaseDialog";
import { RecoveryBoard } from "./RecoveryBoard";
import { ScheduleOtDialog } from "./ScheduleOtDialog";
import { boardByRoom, localDay, roomInUse, STATUS_LABELS, timeRange } from "./ot.helpers";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "./setup-links";

const TONE: Record<string, string> = {
  Scheduled: "border-sky-200 bg-sky-500/10 text-sky-700 dark:border-sky-900 dark:text-sky-400",
  InProgress: "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900 dark:text-amber-400",
  Completed: "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  Cancelled: "border-gray-300 bg-gray-500/10 text-gray-600 dark:border-zinc-700 dark:text-zinc-400",
};

/** The theatre list for a day: each operating theatre with its cases, free or in use. */
export function OTSchedulePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canSchedule = !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:ipd.ot:schedule");

  const [day, setDay] = useState(() => localDay(new Date()));
  // What was loaded and for which day: a day change shows the loading state until its data arrives.
  const [loaded, setLoaded] = useState<{ day: string; rooms: OtRoom[]; cases: OtCase[] } | null>(null);
  const cases = loaded && loaded.day === day ? loaded.cases : null;
  const [failed, setFailed] = useState(false);
  const [booking, setBooking] = useState(false);
  const [openCase, setOpenCase] = useState<string | null>(null);

  // Bumping this reloads the board; a day change reloads it too.
  const [reloadKey, setReloadKey] = useState(0);
  const load = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let alive = true;
    Promise.all([ipdOtService.rooms(), ipdOtService.board(day)])
      .then(([roomList, caseList]) => {
        if (!alive) return;
        setLoaded({ day, rooms: roomList, cases: caseList });
        setFailed(false);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [day, reloadKey]);

  const columns = useMemo(() => boardByRoom(loaded?.rooms ?? [], cases ?? []), [loaded, cases]);
  const shift = (days: number) => {
    const [y, m, d] = day.split("-").map(Number);
    setDay(localDay(new Date(y, m - 1, d + days)));
  };
  const counts = useMemo(() => {
    const list = cases ?? [];
    return {
      total: list.filter((c) => c.status !== "Cancelled").length,
      inTheatre: list.filter((c) => c.status === "InProgress").length,
      done: list.filter((c) => c.status === "Completed").length,
    };
  }, [cases]);

  return (
    <>
      <PageHeader
        title="OT Schedule"
        breadcrumbs={[{ label: "IPD", onClick: () => navigateTo("/ipd/dashboard") }, { label: "OT Schedule" }]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className={`space-y-4 px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" aria-label="Previous day" onClick={() => shift(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Input type="date" aria-label="Day" className="h-8 w-40 text-sm" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
          <Button variant="outline" size="sm" aria-label="Next day" onClick={() => shift(1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDay(localDay(new Date()))}>
            Today
          </Button>
          <Button variant="ghost" size="sm" onClick={() => load()}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
          </Button>
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            {counts.total} surgeries · {counts.inTheatre} in theatre · {counts.done} done
          </span>
          {canSchedule && (
            <Button size="sm" className="ml-auto text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => setBooking(true)}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Book surgery
            </Button>
          )}
        </div>

        <RecoveryBoard reloadKey={reloadKey} onOpen={setOpenCase} />

        {failed && !cases ? (
          <Button variant="outline" size="sm" onClick={() => load()}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Could not load the schedule. Try again
          </Button>
        ) : !cases ? (
          <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading the schedule...
          </p>
        ) : columns.length === 0 ? (
          <SetupRequiredNotice
            message="No operating theatre has been set up. Add a room of type OT, in the branch where surgeries are done, and it appears here."
            link={IPD_SETUP_LINKS.otRoom}
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {columns.map((column) => (
              <section key={column.room.id} className="rounded-xl border border-gray-200 bg-white p-3 dark:border-zinc-800 dark:bg-black" aria-label={column.room.name}>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {column.room.name}
                  </h3>
                  <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${roomInUse(column) ? TONE.InProgress : TONE.Completed}`}>
                    {roomInUse(column) ? "In use" : "Free now"}
                  </span>
                </div>
                {column.cases.length === 0 ? (
                  <p className="py-4 text-center text-xs text-gray-500 dark:text-zinc-400">No surgery on this day.</p>
                ) : (
                  <ul className="space-y-2">
                    {column.cases.map((item) => {
                      const surgeon = item.team.find((m) => m.role === "Surgeon");
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => setOpenCase(item.id)}
                            className="w-full rounded-lg border border-gray-200 p-2.5 text-left hover:border-gray-400 dark:border-zinc-800"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs text-gray-500 dark:text-zinc-400">{timeRange(item.scheduledStart, item.scheduledEnd)}</span>
                              <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${TONE[item.status]}`}>{STATUS_LABELS[item.status]}</span>
                            </div>
                            <div className="mt-1 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                              {item.procedureName}
                              {item.priority !== "Elective" && <span className="ml-2 text-[0.6875rem] text-rose-600 dark:text-rose-400">{item.priority}</span>}
                            </div>
                            <div className="text-xs text-gray-600 dark:text-zinc-400">
                              {item.patientName} · {item.ward}/{item.bedNumber}
                              {surgeon ? ` · ${OT_ROLE_LABELS.Surgeon}: ${surgeon.name}` : ""}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            ))}
          </div>
        )}
      </div>

      {booking && (
        <ScheduleOtDialog
          open
          onClose={() => setBooking(false)}
          onSaved={(saved) => {
            setBooking(false);
            setDay(localDay(new Date(saved.scheduledStart)));
            load();
          }}
        />
      )}
      {openCase && <OtCaseDialog caseId={openCase} open onClose={() => setOpenCase(null)} onChanged={() => load()} />}
    </>
  );
}
