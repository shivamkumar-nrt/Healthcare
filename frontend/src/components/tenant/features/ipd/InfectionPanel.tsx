"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Plus, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  INFECTION_TYPES,
  ISOLATION_PRECAUTIONS,
  ipdInfectionService,
  type ActiveIsolation,
  type AdmissionInfection,
  type InfectionCase,
  type InfectionType,
  type IsolationPrecaution,
  type IsolationRecord,
  type Stewardship,
  type Surveillance,
} from "@/services/ipd-infection.service";
import {
  AWARE_CLASS,
  CASE_LIMITS,
  CASE_STATUS_CLASS,
  INFECTION_TYPE_LABELS,
  ISOLATION_LIMITS,
  PRECAUTION_GUIDANCE,
  accessVerdict,
  acquisitionPreview,
  caseFormProblem,
  casePayload,
  defaultReportRange,
  emptyCaseForm,
  earlierPrecautions,
  emptyIsolationForm,
  endIsolationProblem,
  isolationFormProblem,
  isolationPayload,
  precautionClass,
  rateText,
  reportRangeProblem,
  reviewProblem,
  type CaseForm,
  type IsolationForm,
} from "./infection.helpers";

/**
 * Infection control (BRD 6.18).
 *
 * `AdmissionInfectionPanel` is the admission's Infection control tab:
 * isolation precautions and reported infections. `InfectionControlDialog`
 * opens over the IPD dashboard and the nursing station: who is in isolation
 * now and, for infection control, HAI surveillance and antibiotic use.
 */

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";

const day = (isoDate: string) =>
  new Date(`${isoDate}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });

const caseName = (c: InfectionCase) => (c.infectionType === "Other" ? c.typeLabel : c.infectionType);

export function useInfectionPermissions() {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  return {
    canIsolate: has("tenant:ipd.isolation:manage"),
    canReport: has("tenant:ipd.infection:report"),
    canReview: has("tenant:ipd.infection:review"),
  };
}

export function PrecautionBadge({ precaution, title }: { precaution: string; title?: string }) {
  return (
    <Badge
      variant="outline"
      className={`gap-1 ${precautionClass(precaution)}`}
      title={title ?? PRECAUTION_GUIDANCE[precaution as IsolationPrecaution]}
    >
      <ShieldAlert className="h-3 w-3" />
      {precaution}
    </Badge>
  );
}

/** Compact isolation badges for a bed card or a worklist row. */
export function IsolationBadges({ precautions }: { precautions?: string[] | null }) {
  if (!precautions || precautions.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {precautions.map((p) => (
        <PrecautionBadge key={p} precaution={p} title={`${p} precautions: ${PRECAUTION_GUIDANCE[p as IsolationPrecaution] ?? ""}`} />
      ))}
    </span>
  );
}

// ── Shared dialogs ──

function ReviewCaseDialog({
  target,
  onClose,
  onDone,
}: {
  target: InfectionCase | null;
  onClose: () => void;
  onDone: () => Promise<void> | void;
}) {
  const [status, setStatus] = useState<"Confirmed" | "Ruled out" | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (target) {
      setStatus("");
      setNote("");
    }
  }, [target]);

  const submit = async () => {
    if (!target) return;
    const problem = reviewProblem(status, note);
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      await ipdInfectionService.reviewCase(target.id, {
        status: status as "Confirmed" | "Ruled out",
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success(status === "Confirmed" ? "Case confirmed." : "Case ruled out.");
      onClose();
      await onDone();
    } catch (error) {
      toast.error(errorText(error, "Could not review the case."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Review the case</DialogTitle>
          <DialogDescription>
            {target
              ? `${target.typeLabel} · ${target.patientName} (${target.admissionNumber}) · onset ${day(target.onsetDate)}. A review is final.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Select value={status} onValueChange={(value) => setStatus(value as "Confirmed" | "Ruled out")}>
            <SelectTrigger>
              <SelectValue placeholder="Confirmed or ruled out" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Confirmed">Confirmed</SelectItem>
              <SelectItem value="Ruled out">Ruled out</SelectItem>
            </SelectContent>
          </Select>
          <Textarea
            rows={3}
            maxLength={CASE_LIMITS.reviewNote}
            value={note}
            placeholder={status === "Ruled out" ? "Why it is ruled out (required)" : "Note (optional)"}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save review
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CaseRows({
  cases,
  canReview,
  showPatient,
  onReview,
  onOpenAdmission,
}: {
  cases: InfectionCase[];
  canReview: boolean;
  showPatient: boolean;
  onReview: (c: InfectionCase) => void;
  onOpenAdmission?: (admissionId: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900">
          <tr>
            {showPatient ? <th className="px-3 py-2 text-left font-medium">Patient</th> : null}
            <th className="px-3 py-2 text-left font-medium">Infection</th>
            <th className="px-3 py-2 text-left font-medium">Onset</th>
            <th className="px-3 py-2 text-left font-medium">Acquired</th>
            <th className="px-3 py-2 text-left font-medium">Ward at onset</th>
            <th className="px-3 py-2 text-left font-medium">Status</th>
            <th className="px-3 py-2 text-left font-medium" />
          </tr>
        </thead>
        <tbody>
          {cases.map((c) => (
            <tr key={c.id} className="border-t border-gray-100 align-top dark:border-zinc-800">
              {showPatient ? (
                <td className="px-3 py-2">
                  {onOpenAdmission ? (
                    <button
                      type="button"
                      className="text-left font-medium text-[var(--brand-primary)] hover:underline"
                      onClick={() => onOpenAdmission(c.admissionId)}
                    >
                      {c.patientName}
                    </button>
                  ) : (
                    <span className="font-medium">{c.patientName}</span>
                  )}
                  <p className="text-xs text-gray-500">{c.admissionNumber}</p>
                </td>
              ) : null}
              <td className="px-3 py-2" title={c.typeLabel}>
                <span className="font-medium text-gray-900 dark:text-white">{caseName(c)}</span>
                {c.organism ? <span className="text-gray-600 dark:text-zinc-400"> · {c.organism}</span> : null}
                {c.notes ? <p className="text-xs text-gray-500">{c.notes}</p> : null}
                <p className="text-xs text-gray-400">
                  Reported by {c.reportedByName} · {when(c.reportedAt)}
                </p>
              </td>
              <td className="whitespace-nowrap px-3 py-2 text-gray-700 dark:text-zinc-300">
                {day(c.onsetDate)}
                <p className="text-xs text-gray-500">Stay day {c.stayDay}</p>
              </td>
              <td className="px-3 py-2">
                <Badge
                  variant="outline"
                  className={
                    c.acquisition === "Hospital"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-slate-200 bg-slate-50 text-slate-600"
                  }
                >
                  {c.acquisition === "Hospital" ? "Hospital" : "On admission"}
                </Badge>
              </td>
              <td className="px-3 py-2 text-gray-700 dark:text-zinc-300">
                {c.wardName ?? "—"}
                {c.bedNumber ? <p className="text-xs text-gray-500">Bed {c.bedNumber}</p> : null}
              </td>
              <td className="px-3 py-2">
                <Badge variant="outline" className={CASE_STATUS_CLASS[c.status]}>
                  {c.status}
                </Badge>
                {c.reviewedByName ? (
                  <p className="mt-1 text-xs text-gray-500" title={c.reviewNote ?? undefined}>
                    {c.reviewedByName} · {when(c.reviewedAt)}
                    {c.reviewNote ? `: ${c.reviewNote}` : ""}
                  </p>
                ) : null}
              </td>
              <td className="px-3 py-2 text-right">
                {canReview && c.status === "Suspected" ? (
                  <Button size="sm" variant="outline" onClick={() => onReview(c)}>
                    Review
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── The admission's Infection control tab ──

export function AdmissionInfectionPanel({ admissionId }: { admissionId: string }) {
  const { canIsolate, canReport, canReview } = useInfectionPermissions();
  const [state, setState] = useState<AdmissionInfection | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [isolating, setIsolating] = useState(false);
  const [isoForm, setIsoForm] = useState<IsolationForm>(emptyIsolationForm);
  const [lifting, setLifting] = useState<IsolationRecord | null>(null);
  const [liftReason, setLiftReason] = useState("");

  const [reporting, setReporting] = useState(false);
  const [caseForm, setCaseForm] = useState<CaseForm>(() => emptyCaseForm(""));
  const [reviewing, setReviewing] = useState<InfectionCase | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setState(await ipdInfectionService.forAdmission(admissionId));
    } catch (error) {
      toast.error(errorText(error, "Could not load infection control."));
    } finally {
      setLoading(false);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const activePrecautions = state?.active.map((a) => a.precaution) ?? [];

  const submitIsolation = async () => {
    const problem = isolationFormProblem(isoForm, activePrecautions);
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      await ipdInfectionService.startIsolation(admissionId, isolationPayload(isoForm));
      toast.success(`${isoForm.precaution} precautions started.`);
      setIsolating(false);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not start isolation."));
    } finally {
      setBusy(false);
    }
  };

  const submitLift = async () => {
    if (!lifting) return;
    const problem = endIsolationProblem(liftReason);
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      await ipdInfectionService.endIsolation(lifting.id, liftReason.trim());
      toast.success(`${lifting.precaution} precautions lifted.`);
      setLifting(null);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not lift isolation."));
    } finally {
      setBusy(false);
    }
  };

  const submitCase = async () => {
    if (!state) return;
    const problem = caseFormProblem(caseForm, { admissionDate: state.admissionDate, today: state.today });
    if (problem) {
      toast.error(problem);
      return;
    }
    setBusy(true);
    try {
      const saved = await ipdInfectionService.reportCase(admissionId, casePayload(caseForm));
      toast.success(
        saved.acquisition === "Hospital"
          ? "Infection reported as hospital-acquired. Infection control will review it."
          : "Infection reported as present on admission.",
      );
      setReporting(false);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not report the infection."));
    } finally {
      setBusy(false);
    }
  };

  if (loading && !state) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-gray-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading infection control…
      </div>
    );
  }
  if (!state) return null;

  const preview = acquisitionPreview(state.admissionDate, caseForm.onsetDate);
  // `history` holds every precaution; the ones in force are shown above.
  const earlier = earlierPrecautions(state.history);

  return (
    <div className="space-y-5 p-4">
      {/* ── Isolation ── */}
      <div className="space-y-3 rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Isolation</p>
            {state.active.length === 0 ? (
              <p className="mt-1 flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">
                <ShieldCheck className="h-4 w-4 text-emerald-600" /> No isolation precautions.
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => void load()} disabled={loading}>
              <RefreshCw className="mr-2 h-4 w-4" /> Refresh
            </Button>
            {canIsolate && state.canChange ? (
              <Button
                size="sm"
                onClick={() => {
                  setIsoForm(emptyIsolationForm());
                  setIsolating(true);
                }}
                disabled={activePrecautions.length === ISOLATION_PRECAUTIONS.length}
              >
                <Plus className="mr-2 h-4 w-4" /> Isolate
              </Button>
            ) : null}
          </div>
        </div>

        {state.active.map((a) => (
          <div
            key={a.id}
            className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-gray-100 bg-gray-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/40"
          >
            <div className="min-w-0 space-y-1">
              <p className="flex flex-wrap items-center gap-2">
                <PrecautionBadge precaution={a.precaution} />
                {a.organism ? <span className="text-sm font-medium">{a.organism}</span> : null}
              </p>
              <p className="text-sm text-gray-700 dark:text-zinc-300">{a.guidance}</p>
              <p className="text-sm text-gray-600 dark:text-zinc-400">{a.reason}</p>
              <p className="text-xs text-gray-500">
                Started by {a.startedByName} · {when(a.startedAt)}
              </p>
            </div>
            {canIsolate && state.canChange ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setLiftReason("");
                  setLifting(a);
                }}
              >
                Lift
              </Button>
            ) : null}
          </div>
        ))}

        {earlier.length > 0 ? (
          <div className="space-y-1">
            <p className="text-xs font-semibold text-gray-500">Earlier precautions</p>
            <ul className="space-y-1 text-sm text-gray-700 dark:text-zinc-300">
              {earlier.map((h) => (
                <li key={h.id}>
                  <span className="font-medium">{h.precaution}</span>
                  {h.organism ? ` (${h.organism})` : ""} · {when(h.startedAt)} to {when(h.endedAt)}
                  {h.endReason ? ` · ${h.endReason}` : ""}
                  {h.endedByName ? ` · ${h.endedByName}` : ""}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>

      {/* ── Infections ── */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Infections reported</h3>
          {canReport ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setCaseForm(emptyCaseForm(state.today));
                setReporting(true);
              }}
            >
              <AlertTriangle className="mr-2 h-4 w-4" /> Report infection
            </Button>
          ) : null}
        </div>
        {state.cases.length === 0 ? (
          <p className="text-sm text-gray-500">No infection reported for this admission.</p>
        ) : (
          <CaseRows cases={state.cases} canReview={canReview} showPatient={false} onReview={setReviewing} />
        )}
        <p className="text-xs text-gray-500">
          An infection that begins on day 3 of the stay or later counts as hospital-acquired (admission day is day 1).
        </p>
      </div>

      {/* ── Starting isolation ── */}
      <Dialog open={isolating} onOpenChange={setIsolating}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Start isolation</DialogTitle>
            <DialogDescription>The bed board and the nursing worklist show the precaution until it is lifted.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="iso-precaution">Precaution</Label>
              <Select
                value={isoForm.precaution}
                onValueChange={(value) => setIsoForm((prev) => ({ ...prev, precaution: value as IsolationPrecaution }))}
              >
                <SelectTrigger id="iso-precaution">
                  <SelectValue placeholder="Choose a precaution" />
                </SelectTrigger>
                <SelectContent>
                  {ISOLATION_PRECAUTIONS.map((p) => (
                    <SelectItem key={p} value={p} disabled={activePrecautions.includes(p)}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {isoForm.precaution ? (
                <p className="text-xs text-gray-500">{PRECAUTION_GUIDANCE[isoForm.precaution]}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="iso-organism">Organism (optional)</Label>
              <Input
                id="iso-organism"
                maxLength={ISOLATION_LIMITS.organism}
                value={isoForm.organism}
                placeholder="MRSA"
                onChange={(e) => setIsoForm((prev) => ({ ...prev, organism: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="iso-reason">Why</Label>
              <Textarea
                id="iso-reason"
                rows={3}
                maxLength={ISOLATION_LIMITS.reason}
                value={isoForm.reason}
                placeholder="MRSA grown in wound swab"
                onChange={(e) => setIsoForm((prev) => ({ ...prev, reason: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsolating(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void submitIsolation()} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Start isolation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Lifting isolation ── */}
      <Dialog open={lifting !== null} onOpenChange={(open) => (!open ? setLifting(null) : undefined)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Lift {lifting?.precaution ?? ""} precautions</DialogTitle>
            <DialogDescription>The precaution moves to the history with the reason given.</DialogDescription>
          </DialogHeader>
          <Textarea
            rows={3}
            maxLength={ISOLATION_LIMITS.endReason}
            value={liftReason}
            placeholder="Three negative screens"
            onChange={(e) => setLiftReason(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setLifting(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void submitLift()} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Lift precautions
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Reporting an infection ── */}
      <Dialog open={reporting} onOpenChange={setReporting}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Report an infection</DialogTitle>
            <DialogDescription>
              It is recorded as suspected until infection control confirms it or rules it out.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="case-type">Infection</Label>
              <Select
                value={caseForm.infectionType}
                onValueChange={(value) => setCaseForm((prev) => ({ ...prev, infectionType: value as InfectionType }))}
              >
                <SelectTrigger id="case-type">
                  <SelectValue placeholder="Choose the infection" />
                </SelectTrigger>
                <SelectContent>
                  {INFECTION_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t === "Other" ? "Other" : `${t}: ${INFECTION_TYPE_LABELS[t]}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {caseForm.infectionType === "Other" ? (
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="case-other">Name of the infection</Label>
                <Input
                  id="case-other"
                  maxLength={CASE_LIMITS.otherType}
                  value={caseForm.otherType}
                  onChange={(e) => setCaseForm((prev) => ({ ...prev, otherType: e.target.value }))}
                />
              </div>
            ) : null}
            <div className="space-y-2">
              <Label htmlFor="case-onset">Onset date</Label>
              <Input
                id="case-onset"
                type="date"
                max={state.today}
                value={caseForm.onsetDate}
                onChange={(e) => setCaseForm((prev) => ({ ...prev, onsetDate: e.target.value }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="case-organism">Organism (optional)</Label>
              <Input
                id="case-organism"
                maxLength={CASE_LIMITS.organism}
                value={caseForm.organism}
                placeholder="E. coli"
                onChange={(e) => setCaseForm((prev) => ({ ...prev, organism: e.target.value }))}
              />
            </div>
            {preview ? <p className="text-xs text-gray-600 sm:col-span-2 dark:text-zinc-400">{preview}</p> : null}
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="case-notes">Notes (optional)</Label>
              <Textarea
                id="case-notes"
                rows={3}
                maxLength={CASE_LIMITS.notes}
                value={caseForm.notes}
                placeholder="Fever and cloudy urine; catheter in since day 2"
                onChange={(e) => setCaseForm((prev) => ({ ...prev, notes: e.target.value }))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReporting(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void submitCase()} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Report
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ReviewCaseDialog target={reviewing} onClose={() => setReviewing(null)} onDone={load} />
    </div>
  );
}

// ── Infection control over the dashboard and the nursing station ──

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 px-3 py-2 dark:border-zinc-800">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-lg font-semibold text-gray-900 dark:text-white">{value}</p>
      {hint ? <p className="text-xs text-gray-400">{hint}</p> : null}
    </div>
  );
}

function IsolationNow({ onOpenAdmission }: { onOpenAdmission: (id: string) => void }) {
  const [rows, setRows] = useState<ActiveIsolation[] | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await ipdInfectionService.activeIsolation());
    } catch (error) {
      toast.error(errorText(error, "Could not load the isolation list."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-gray-600 dark:text-zinc-400">
          {rows ? `${rows.length} precaution${rows.length === 1 ? "" : "s"} in force.` : " "}
        </p>
        <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw className="mr-2 h-4 w-4" /> Refresh
        </Button>
      </div>
      {rows && rows.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">
          <ShieldCheck className="h-4 w-4 text-emerald-600" /> Nobody is in isolation.
        </p>
      ) : null}
      {rows && rows.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Ward / bed</th>
                <th className="px-3 py-2 text-left font-medium">Patient</th>
                <th className="px-3 py-2 text-left font-medium">Precaution</th>
                <th className="px-3 py-2 text-left font-medium">Why</th>
                <th className="px-3 py-2 text-left font-medium">Since</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-gray-100 align-top dark:border-zinc-800">
                  <td className="whitespace-nowrap px-3 py-2">
                    {r.wardName ?? "—"}
                    {r.bedNumber ? <span className="text-gray-500"> · {r.bedNumber}</span> : null}
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      className="text-left font-medium text-[var(--brand-primary)] hover:underline"
                      onClick={() => onOpenAdmission(r.admissionId)}
                    >
                      {r.patientName}
                    </button>
                    <p className="text-xs text-gray-500">{r.admissionNumber}</p>
                  </td>
                  <td className="px-3 py-2">
                    <PrecautionBadge precaution={r.precaution} />
                    {r.organism ? <p className="mt-1 text-xs text-gray-600">{r.organism}</p> : null}
                  </td>
                  <td className="px-3 py-2 text-gray-700 dark:text-zinc-300">{r.reason}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-gray-600">
                    {when(r.startedAt)}
                    <p className="text-xs text-gray-400">{r.startedByName}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function RangePicker({
  from,
  to,
  onChange,
  onRefresh,
  loading,
}: {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
  onRefresh: () => void;
  loading: boolean;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="space-y-1">
        <Label htmlFor="ic-from">From</Label>
        <Input id="ic-from" type="date" className="w-40" value={from} onChange={(e) => onChange({ from: e.target.value, to })} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="ic-to">To</Label>
        <Input id="ic-to" type="date" className="w-40" value={to} onChange={(e) => onChange({ from, to: e.target.value })} />
      </div>
      <Button variant="ghost" size="sm" onClick={onRefresh} disabled={loading}>
        {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
        Refresh
      </Button>
    </div>
  );
}

function SurveillanceView({
  data,
  onReview,
  onOpenAdmission,
}: {
  data: Surveillance;
  onReview: (c: InfectionCase) => void;
  onOpenAdmission: (id: string) => void;
}) {
  const active = data.clusters.filter((c) => c.active);
  const earlier = data.clusters.filter((c) => !c.active);
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Hospital-acquired" value={data.totals.hospitalAcquired} hint={`${data.totals.presentOnAdmission} present on admission`} />
        <Stat
          label="HAI per 1,000 patient-days"
          value={rateText(data.totals.haiPer1000PatientDays)}
          hint={`${data.totals.patientDays} patient-days`}
        />
        <Stat label="Awaiting review" value={data.totals.suspected} />
        <Stat label="Confirmed" value={data.totals.confirmed} hint={`${data.totals.ruledOut} ruled out`} />
      </div>

      {active.length > 0 ? (
        <div className="space-y-1 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {active.map((c) => (
            <p key={`${c.wardId}-${c.label}-${c.firstOnset}`} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Possible outbreak: {c.caseIds.length} hospital-acquired {c.label} cases in {c.wardName} between{" "}
              {day(c.firstOnset)} and {day(c.lastOnset)}.
            </p>
          ))}
        </div>
      ) : (
        <p className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          No cluster now: fewer than {data.minCases} hospital-acquired cases of one kind in any ward within {data.windowDays} days.
        </p>
      )}
      {earlier.length > 0 ? (
        <p className="text-xs text-gray-500">
          Earlier in the period:{" "}
          {earlier.map((c) => `${c.caseIds.length} ${c.label} in ${c.wardName} (${day(c.firstOnset)} to ${day(c.lastOnset)})`).join("; ")}.
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">By ward</h3>
          <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Ward</th>
                  <th className="px-3 py-2 text-right font-medium">Patient-days</th>
                  <th className="px-3 py-2 text-right font-medium">HAI</th>
                  <th className="px-3 py-2 text-right font-medium">Per 1,000</th>
                </tr>
              </thead>
              <tbody>
                {data.wards.map((w) => (
                  <tr key={w.wardId ?? w.wardName} className="border-t border-gray-100 dark:border-zinc-800">
                    <td className="px-3 py-2">{w.wardName}</td>
                    <td className="px-3 py-2 text-right">{w.patientDays}</td>
                    <td className="px-3 py-2 text-right">{w.hospitalAcquired}</td>
                    <td className="px-3 py-2 text-right">{rateText(w.haiPer1000PatientDays)}</td>
                  </tr>
                ))}
                {data.wards.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-3 text-center text-gray-500">
                      No ward had patients in this period.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">By infection</h3>
          <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Infection</th>
                  <th className="px-3 py-2 text-right font-medium">Hospital-acquired</th>
                  <th className="px-3 py-2 text-right font-medium">All reported</th>
                </tr>
              </thead>
              <tbody>
                {data.byType.map((t) => (
                  <tr key={t.infectionType} className="border-t border-gray-100 dark:border-zinc-800">
                    <td className="px-3 py-2" title={t.label}>
                      {t.infectionType}
                    </td>
                    <td className="px-3 py-2 text-right">{t.hospitalAcquired}</td>
                    <td className="px-3 py-2 text-right">{t.total}</td>
                  </tr>
                ))}
                {data.byType.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-3 py-3 text-center text-gray-500">
                      No infection reported in this period.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Cases</h3>
        {data.cases.length === 0 ? (
          <p className="text-sm text-gray-500">No infection reported in this period.</p>
        ) : (
          <CaseRows cases={data.cases} canReview showPatient onReview={onReview} onOpenAdmission={onOpenAdmission} />
        )}
        <p className="text-xs text-gray-500">
          Ruled-out cases are listed but left out of the rates and the outbreak check.
        </p>
      </div>
    </div>
  );
}

function StewardshipView({ data }: { data: Stewardship }) {
  const target = data.accessTargetPercent;
  const verdict = accessVerdict(data.totals.accessPercent, target);
  const rows = [...data.wards, { ...data.totals, wardId: "__all", wardName: "All wards" }];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Patients on antibiotics" value={data.totals.patientsOnAntibiotics} />
        <Stat label="Days of therapy" value={data.totals.daysOfTherapy} hint={`${data.totals.doses} doses given`} />
        <Stat
          label="DOT per 1,000 patient-days"
          value={rateText(data.totals.dotPer1000PatientDays)}
          hint={`${data.totals.patientDays} patient-days`}
        />
        <Stat
          label="Access share"
          value={data.totals.accessPercent === null ? "—" : `${data.totals.accessPercent}%`}
          hint={`WHO target ${target}% or more`}
        />
      </div>
      {verdict === "below" ? (
        <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Access antibiotics are {data.totals.accessPercent}% of days of therapy, under the WHO target of {target}%.
          Review Watch and Reserve use.
        </p>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">By ward (days of therapy)</h3>
        <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Ward</th>
                <th className="px-3 py-2 text-right font-medium">Patients</th>
                <th className="px-3 py-2 text-right font-medium">DOT</th>
                <th className="px-3 py-2 text-right font-medium">Per 1,000</th>
                <th className="px-3 py-2 text-right font-medium">Access</th>
                <th className="px-3 py-2 text-right font-medium">Watch</th>
                <th className="px-3 py-2 text-right font-medium">Reserve</th>
                <th className="px-3 py-2 text-right font-medium">Other</th>
                <th className="px-3 py-2 text-right font-medium">Access %</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => {
                const v = accessVerdict(w.accessPercent, target);
                const total = w.wardId === "__all";
                return (
                  <tr
                    key={w.wardId ?? w.wardName}
                    className={`border-t border-gray-100 dark:border-zinc-800 ${total ? "bg-gray-50 font-semibold dark:bg-zinc-900" : ""}`}
                  >
                    <td className="px-3 py-2">{w.wardName}</td>
                    <td className="px-3 py-2 text-right">{w.patientsOnAntibiotics}</td>
                    <td className="px-3 py-2 text-right">{w.daysOfTherapy}</td>
                    <td className="px-3 py-2 text-right">{rateText(w.dotPer1000PatientDays)}</td>
                    <td className="px-3 py-2 text-right">{w.byGroup.Access}</td>
                    <td className="px-3 py-2 text-right">{w.byGroup.Watch}</td>
                    <td className="px-3 py-2 text-right">{w.byGroup.Reserve}</td>
                    <td className="px-3 py-2 text-right">{w.byGroup.Unclassified}</td>
                    <td
                      className={`px-3 py-2 text-right ${v === "below" ? "text-amber-700" : v === "met" ? "text-emerald-700" : "text-gray-400"}`}
                    >
                      {w.accessPercent === null ? "—" : `${w.accessPercent}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-500">
          One day of therapy is one antibiotic given to one patient on one day. Other means an antibiotic not on the
          WHO AWaRe list.
        </p>
      </div>

      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Antibiotics given</h3>
        {data.antibiotics.length === 0 ? (
          <p className="text-sm text-gray-500">No antibiotic was given in this period.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Antibiotic</th>
                  <th className="px-3 py-2 text-left font-medium">AWaRe</th>
                  <th className="px-3 py-2 text-right font-medium">DOT</th>
                  <th className="px-3 py-2 text-right font-medium">Doses</th>
                  <th className="px-3 py-2 text-right font-medium">Patients</th>
                </tr>
              </thead>
              <tbody>
                {data.antibiotics.map((a) => (
                  <tr key={a.name} className="border-t border-gray-100 dark:border-zinc-800">
                    <td className="px-3 py-2">{a.name}</td>
                    <td className="px-3 py-2">
                      <Badge variant="outline" className={AWARE_CLASS[a.group]}>
                        {a.group === "Unclassified" ? "Not listed" : a.group}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">{a.daysOfTherapy}</td>
                    <td className="px-3 py-2 text-right">{a.doses}</td>
                    <td className="px-3 py-2 text-right">{a.patients}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

const todayIso = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

export function InfectionControlDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { canReview } = useInfectionPermissions();
  const { navigateTo } = useTenantDashboardContext();
  const [tab, setTab] = useState("isolation");
  const [range, setRange] = useState(() => defaultReportRange(todayIso()));
  const [surveillance, setSurveillance] = useState<Surveillance | null>(null);
  const [stewardship, setStewardship] = useState<Stewardship | null>(null);
  const [loading, setLoading] = useState(false);
  const [reviewing, setReviewing] = useState<InfectionCase | null>(null);

  const openAdmission = (admissionId: string) => {
    onOpenChange(false);
    navigateTo(`/ipd/admissions/${admissionId}`);
  };

  const loadReport = useCallback(
    async (which: "surveillance" | "stewardship") => {
      const problem = reportRangeProblem(range.from, range.to);
      if (problem) {
        toast.error(problem);
        return;
      }
      setLoading(true);
      try {
        if (which === "surveillance") setSurveillance(await ipdInfectionService.surveillance(range));
        else setStewardship(await ipdInfectionService.stewardship(range));
      } catch (error) {
        toast.error(errorText(error, "Could not load the report."));
      } finally {
        setLoading(false);
      }
    },
    [range],
  );

  // Load when a report tab opens; a change of dates waits for Refresh.
  const loadRef = useRef(loadReport);
  useEffect(() => {
    loadRef.current = loadReport;
  }, [loadReport]);
  useEffect(() => {
    if (!open || !canReview) return;
    if (tab === "surveillance" || tab === "stewardship") void loadRef.current(tab);
  }, [open, canReview, tab]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Infection control</DialogTitle>
          <DialogDescription>
            Isolation precautions in force{canReview ? ", hospital-acquired infections and antibiotic use" : ""}.
          </DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="isolation">Isolation now</TabsTrigger>
            {canReview ? <TabsTrigger value="surveillance">Surveillance</TabsTrigger> : null}
            {canReview ? <TabsTrigger value="stewardship">Antibiotic use</TabsTrigger> : null}
          </TabsList>

          <TabsContent value="isolation" className="pt-3">
            {open ? <IsolationNow onOpenAdmission={openAdmission} /> : null}
          </TabsContent>

          {canReview ? (
            <TabsContent value="surveillance" className="space-y-4 pt-3">
              <RangePicker
                from={range.from}
                to={range.to}
                onChange={setRange}
                onRefresh={() => void loadReport("surveillance")}
                loading={loading}
              />
              {surveillance ? (
                <SurveillanceView data={surveillance} onReview={setReviewing} onOpenAdmission={openAdmission} />
              ) : loading ? null : (
                <p className="text-sm text-gray-500">Choose a period.</p>
              )}
            </TabsContent>
          ) : null}

          {canReview ? (
            <TabsContent value="stewardship" className="space-y-4 pt-3">
              <RangePicker
                from={range.from}
                to={range.to}
                onChange={setRange}
                onRefresh={() => void loadReport("stewardship")}
                loading={loading}
              />
              {stewardship ? <StewardshipView data={stewardship} /> : loading ? null : (
                <p className="text-sm text-gray-500">Choose a period.</p>
              )}
            </TabsContent>
          ) : null}
        </Tabs>
        <ReviewCaseDialog
          target={reviewing}
          onClose={() => setReviewing(null)}
          onDone={() => loadReport("surveillance")}
        />
      </DialogContent>
    </Dialog>
  );
}
