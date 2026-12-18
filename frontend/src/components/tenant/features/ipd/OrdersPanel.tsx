"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, FlaskConical, Loader2, Mic, Pause, Pill, Play, Plus, RefreshCw, ShieldAlert, Square } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { ipdOrdersService, type IpdLabInfo, type IpdOrder } from "@/services/ipd-orders.service";
import { groupOrders, orderSummary } from "./ipd-orders.helpers";
import { AiScribeDialog } from "./AiScribeDialog";
import { NewOrderDialog } from "./NewOrderDialog";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const STATUS_STYLE: Record<string, string> = {
  Active: "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  Held: "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900 dark:text-amber-400",
  Stopped: "border-gray-200 bg-gray-500/10 text-gray-600 dark:border-zinc-700 dark:text-zinc-400",
  Completed: "border-sky-200 bg-sky-500/10 text-sky-700 dark:border-sky-900 dark:text-sky-400",
};

type ReasonAction = { order: IpdOrder; kind: "hold" | "stop" | "prn" };

const REASON_COPY: Record<ReasonAction["kind"], { title: string; description: string; placeholder: string; button: string }> = {
  hold: {
    title: "Hold this order",
    description: "Doses not yet given are cancelled until the order is resumed. What has been given stays on the chart.",
    placeholder: "e.g. Nil by mouth for procedure",
    button: "Hold order",
  },
  stop: {
    title: "Stop this order",
    description: "Doses not yet given are cancelled. This cannot be undone; place a new order to start again.",
    placeholder: "e.g. Course complete, changed to oral",
    button: "Stop order",
  },
  prn: {
    title: "Give a PRN dose",
    description: "Records a dose given now. High-alert medicines wait for a second nurse to check them first.",
    placeholder: "e.g. Pain 7/10 after dressing",
    button: "Record dose",
  },
};

const FLAG_STYLE: Record<string, string> = {
  Normal: "text-gray-700 dark:text-zinc-300",
  High: "text-amber-600 dark:text-amber-400",
  Low: "text-amber-600 dark:text-amber-400",
  Critical: "text-red-600 dark:text-red-400",
};

/** What the lab has done with a test order, and its results once there are any. */
function LabResults({ lab }: { lab: IpdLabInfo }) {
  return (
    <div className="mt-1.5 space-y-1.5">
      <p className="flex flex-wrap items-center gap-2 text-xs text-gray-700 dark:text-zinc-300">
        <span>Lab status: <span style={{ fontWeight: 600 }}>{lab.status}</span></span>
        <span className="text-gray-400">· {lab.tests.map((t) => t.name).join(", ")}</span>
        {lab.hasCritical && (
          <Badge variant="outline" className="border-red-300 bg-red-500/10 px-1.5 py-0 text-[0.625rem] text-red-700 dark:border-red-900 dark:text-red-400">
            <AlertTriangle className="mr-0.5 h-3 w-3" /> Critical result
          </Badge>
        )}
      </p>
      {lab.clinicalInfo && <p className="text-xs text-gray-500 dark:text-zinc-400">Clinical information: {lab.clinicalInfo}</p>}
      {lab.tests.some((t) => t.results.length > 0) && (
        <div className="overflow-x-auto rounded-md border border-gray-200 dark:border-zinc-800">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-2 py-1 text-left font-medium">Test</th>
                <th className="px-2 py-1 text-left font-medium">Result</th>
                <th className="px-2 py-1 text-left font-medium">Reference</th>
              </tr>
            </thead>
            <tbody>
              {lab.tests.flatMap((t) =>
                t.results.map((r) => (
                  <tr key={`${t.name}-${r.parameter}`} className="border-t border-gray-100 dark:border-zinc-800/60">
                    <td className="px-2 py-1 text-gray-700 dark:text-zinc-300">{r.parameter}</td>
                    <td className={`px-2 py-1 ${FLAG_STYLE[r.flag] ?? ""}`} style={r.flag !== "Normal" ? { fontWeight: 600 } : undefined}>
                      {r.value} {r.unit} {r.flag !== "Normal" ? `(${r.flag})` : ""}
                    </td>
                    <td className="px-2 py-1 text-gray-500 dark:text-zinc-400">{r.refRange}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Doctors' orders for this admission: place, hold, resume and stop, with each order's history. */
export function OrdersPanel({
  admissionId,
  isActive,
  onChanged,
}: {
  admissionId: string;
  /** New orders and changes need an admitted patient. */
  isActive: boolean;
  /** Called after any change, so the medication chart can refresh. */
  onChanged?: () => void;
}) {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  const canPlace = has("tenant:ipd.orders:place");
  const canDictate = canPlace && has("tenant:ipd.ai:use");
  const canAdminister = has("tenant:ipd.nursing:administer");

  const [orders, setOrders] = useState<IpdOrder[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [dictating, setDictating] = useState(false);
  const [action, setAction] = useState<ReasonAction | null>(null);
  const [reason, setReason] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setOrders(await ipdOrdersService.list(admissionId));
    } catch (error) {
      console.error("Failed to load orders", error);
      setLoadFailed(true);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(() => groupOrders(orders ?? []), [orders]);

  const changed = async () => {
    await load();
    onChanged?.();
  };

  const run = async (work: () => Promise<void>, failure: string) => {
    setIsBusy(true);
    try {
      await work();
    } catch (error) {
      toast.error(errorText(error, failure));
    } finally {
      setIsBusy(false);
    }
  };

  const resume = (order: IpdOrder) =>
    run(async () => {
      await ipdOrdersService.resume(order.id);
      toast.success("Order resumed.");
      await changed();
    }, "Could not resume the order.");

  const submitReason = () =>
    run(async () => {
      if (!action) return;
      const text = reason.trim();
      if (action.kind === "hold") await ipdOrdersService.hold(action.order.id, text);
      else if (action.kind === "stop") await ipdOrdersService.stop(action.order.id, text);
      else await ipdOrdersService.recordPrnDose(action.order.id, text);
      toast.success(action.kind === "prn" ? "Dose recorded." : action.kind === "hold" ? "Order held." : "Order stopped.");
      setAction(null);
      setReason("");
      await changed();
    }, "Could not save.");

  if (orders === null && !loadFailed) {
    return (
      <div className="flex items-center gap-2 px-6 py-10 text-xs text-gray-500 dark:text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading orders...
      </div>
    );
  }
  if (loadFailed && orders === null) {
    return (
      <div className="px-6 py-10 text-center">
        <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          Could not load orders
        </p>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Try again
        </Button>
      </div>
    );
  }

  const renderOrder = (order: IpdOrder) => {
    const med = order.medication;
    const live = order.status === "Active" || order.status === "Held";
    return (
      <div key={order.id} className="px-4 py-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {med ? <Pill className="h-3.5 w-3.5 text-emerald-500" /> : null}
              {order.lab ? <FlaskConical className="h-3.5 w-3.5 text-sky-500" /> : null}
              <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                {med ? med.medicineName : order.lab ? "Lab tests" : `${order.orderType} order`}
              </span>
              <Badge variant="outline" className={`px-1.5 py-0 text-[0.625rem] ${STATUS_STYLE[order.status] ?? ""}`}>
                {order.status}
              </Badge>
              {order.priority !== "Routine" && (
                <Badge variant="outline" className="border-red-200 px-1.5 py-0 text-[0.625rem] text-red-600 dark:border-red-900 dark:text-red-400">
                  {order.priority}
                </Badge>
              )}
              {med?.isHighAlert && (
                <Badge variant="outline" className="border-amber-200 px-1.5 py-0 text-[0.625rem] text-amber-700 dark:border-amber-900 dark:text-amber-400">
                  <ShieldAlert className="mr-0.5 h-3 w-3" /> High alert
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-gray-700 dark:text-zinc-300">{orderSummary(order)}</p>
            {med?.prnIndication && <p className="text-xs text-gray-500 dark:text-zinc-400">Give when: {med.prnIndication}</p>}
            {med?.indication && <p className="text-xs text-gray-500 dark:text-zinc-400">For: {med.indication}</p>}
            {order.lab && <LabResults lab={order.lab} />}
            {med?.instructions && <p className="text-xs text-gray-500 dark:text-zinc-400">{med.instructions}</p>}
            {med?.overrideReason && (
              <p className="mt-1 flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> Ordered despite an alert: {med.overrideReason}
              </p>
            )}
            <p className="mt-1 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              {order.orderedByName} · {when(order.orderedAt)}
              {order.doses && !med?.isPrn
                ? ` · ${order.doses.given} given, ${order.doses.pending} to give${order.doses.notGiven ? `, ${order.doses.notGiven} not given` : ""}`
                : ""}
            </p>
          </div>

          {isActive && live && (
            <div className="flex flex-wrap gap-1.5">
              {med?.isPrn && order.status === "Active" && canAdminister && (
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={isBusy} onClick={() => { setReason(""); setAction({ order, kind: "prn" }); }}>
                  <Pill className="mr-1 h-3 w-3" /> Give PRN dose
                </Button>
              )}
              {canPlace && order.status === "Active" && !order.lab && (
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={isBusy} onClick={() => { setReason(""); setAction({ order, kind: "hold" }); }}>
                  <Pause className="mr-1 h-3 w-3" /> Hold
                </Button>
              )}
              {canPlace && order.status === "Held" && (
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={isBusy} onClick={() => void resume(order)}>
                  <Play className="mr-1 h-3 w-3" /> Resume
                </Button>
              )}
              {canPlace && (
                <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600 dark:text-red-400" disabled={isBusy} onClick={() => { setReason(""); setAction({ order, kind: "stop" }); }}>
                  <Square className="mr-1 h-3 w-3" /> Stop
                </Button>
              )}
            </div>
          )}
        </div>

        {order.statusHistory.length > 1 && (
          <div className="mt-2">
            <button
              type="button"
              className="text-[0.6875rem] text-gray-500 underline-offset-2 hover:underline dark:text-zinc-400"
              onClick={() => setExpanded(expanded === order.id ? null : order.id)}
            >
              {expanded === order.id ? "Hide history" : `History (${order.statusHistory.length})`}
            </button>
            {expanded === order.id && (
              <ul className="mt-1.5 space-y-1 border-l-2 border-gray-200 pl-3 dark:border-zinc-700">
                {order.statusHistory.map((entry) => (
                  <li key={`${entry.status}-${entry.at}`} className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                    <span style={{ fontWeight: 600 }}>{entry.status}</span> · {entry.byName} · {when(entry.at)}
                    {entry.reason ? ` · ${entry.reason}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  };

  const section = (title: string, rows: IpdOrder[]) =>
    rows.length > 0 && (
      <section>
        <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
          {title.toUpperCase()} ({rows.length})
        </h4>
        <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
          {rows.map(renderOrder)}
        </div>
      </section>
    );

  const copy = action ? REASON_COPY[action.kind] : null;

  return (
    <div className="space-y-5 px-4 py-4 md:px-6 md:py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="mb-1 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Orders
          </h3>
          <p className="text-xs text-gray-600 dark:text-zinc-400">
            Medicine and care instructions for this patient. Medicine orders create the doses on the medication chart.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => void load()}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
          </Button>
          {canDictate && isActive && (
            <Button variant="outline" size="sm" onClick={() => setDictating(true)}>
              <Mic className="mr-1 h-3.5 w-3.5" /> Dictate orders
            </Button>
          )}
          {canPlace && isActive && (
            <Button size="sm" onClick={() => setNewOpen(true)} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
              <Plus className="mr-1 h-3.5 w-3.5" /> New order
            </Button>
          )}
        </div>
      </div>

      {(orders ?? []).length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 px-6 py-10 text-center dark:border-zinc-700">
          <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            No orders yet
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-gray-500 dark:text-zinc-400">
            {canPlace && isActive ? "Use New order to prescribe a medicine or give a care instruction." : "Orders placed by the doctor will appear here."}
          </p>
        </div>
      ) : (
        <>
          {section("Current", grouped.current)}
          {section("Finished", grouped.past)}
        </>
      )}

      {dictating && (
        <AiScribeDialog
          admissionId={admissionId}
          useCase="ipd_orders"
          open
          onClose={() => setDictating(false)}
          onSaved={() => void changed()}
        />
      )}

      {newOpen && (
        <NewOrderDialog
          admissionId={admissionId}
          open
          onClose={() => setNewOpen(false)}
          onPlaced={() => {
            setNewOpen(false);
            void changed();
          }}
        />
      )}

      <Dialog open={action !== null} onOpenChange={(next) => !next && !isBusy && setAction(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{copy?.title}</DialogTitle>
            <DialogDescription>
              {action?.order.medication ? `${action.order.medication.medicineName}. ` : ""}
              {copy?.description}
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label className="mb-1.5 block text-xs">
              Reason <span className="text-red-500">*</span>
            </Label>
            <Textarea rows={3} autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={copy?.placeholder} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAction(null)} disabled={isBusy}>
              Cancel
            </Button>
            <Button
              onClick={() => void submitReason()}
              disabled={isBusy || reason.trim().length < 3}
              className="text-white"
              style={{ backgroundColor: action?.kind === "stop" ? "#dc2626" : "var(--brand-primary)" }}
            >
              {copy?.button}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
