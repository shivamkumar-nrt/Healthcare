"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Mic, Pencil, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { AiScribeDialog } from "./AiScribeDialog";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  IPD_INTAKE_TYPES,
  IPD_OUTPUT_TYPES,
  ipdNursingService,
  type CarePlan,
  type Handover,
  type IoChart,
} from "@/services/ipd-nursing.service";
import { describeBalance, formatBalance, ioTimeLabel } from "./nursing-care.helpers";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

type Section = "fluids" | "plans" | "handover";
const SECTIONS: { value: Section; label: string }[] = [
  { value: "fluids", label: "Fluid chart" },
  { value: "plans", label: "Care plans" },
  { value: "handover", label: "Handover" },
];

/** A nurse's view of one patient: fluids in and out, care plans, and shift handover. */
export function NursingCarePanel({ admissionId, isActive }: { admissionId: string; isActive: boolean }) {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canCare = !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:ipd.nursing:care") && isActive;
  const [section, setSection] = useState<Section>("fluids");

  return (
    <div className="space-y-5 px-4 py-4 md:px-6 md:py-6">
      <div className="flex rounded-md border border-gray-200 p-0.5 dark:border-zinc-800 md:w-fit">
        {SECTIONS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            onClick={() => setSection(value)}
            className={`flex-1 rounded px-4 py-1.5 text-xs md:flex-none ${
              section === value ? "bg-gray-100 text-gray-900 dark:bg-zinc-800 dark:text-white" : "text-gray-500 dark:text-zinc-400"
            }`}
            style={section === value ? { fontWeight: 600 } : undefined}
          >
            {label}
          </button>
        ))}
      </div>
      {section === "fluids" && <FluidChart admissionId={admissionId} canCare={canCare} />}
      {section === "plans" && <CarePlans admissionId={admissionId} canCare={canCare} />}
      {section === "handover" && <HandoverSection admissionId={admissionId} canCare={canCare} />}
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
      <Loader2 className="h-4 w-4 animate-spin" /> {label}
    </p>
  );
}

// ── Fluids ──

function FluidChart({ admissionId, canCare }: { admissionId: string; canCare: boolean }) {
  const [chart, setChart] = useState<IoChart | null>(null);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<"Intake" | "Output">("Intake");
  const [type, setType] = useState<string>("Oral");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setChart(await ipdNursingService.listIo(admissionId));
    } catch (error) {
      console.error("Failed to load the fluid chart", error);
      setFailed(true);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const types: readonly string[] = kind === "Intake" ? IPD_INTAKE_TYPES : IPD_OUTPUT_TYPES;
  const amountMl = Number(amount);
  const valid = Number.isInteger(amountMl) && amountMl >= 1 && amountMl <= 5000;

  const save = async () => {
    setIsSaving(true);
    try {
      await ipdNursingService.recordIo(admissionId, { kind, type, amountMl, note: note.trim() || undefined });
      toast.success(`${kind} recorded.`);
      setAmount("");
      setNote("");
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not record the entry."));
    } finally {
      setIsSaving(false);
    }
  };

  if (failed && !chart) {
    return (
      <Button variant="outline" size="sm" onClick={() => void load()}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Could not load the fluid chart. Try again
      </Button>
    );
  }
  if (!chart) return <Loading label="Loading fluid chart..." />;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Intake, last 24 h", value: `${chart.last24h.intakeMl} ml` },
          { label: "Output, last 24 h", value: `${chart.last24h.outputMl} ml` },
          { label: "Balance, last 24 h", value: formatBalance(chart.last24h.balanceMl) },
        ].map((stat) => (
          <div key={stat.label} className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black">
            <div className="text-xs text-gray-500 dark:text-zinc-400">{stat.label}</div>
            <div className="text-xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
              {stat.value}
            </div>
          </div>
        ))}
        <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black">
          <div className="mb-1 text-xs text-gray-500 dark:text-zinc-400">By shift (balance)</div>
          {chart.byShift.map((s) => (
            <div key={s.shift} className="flex justify-between text-xs text-gray-700 dark:text-zinc-300">
              <span>{s.shift}</span>
              <span>{formatBalance(s.balanceMl)}</span>
            </div>
          ))}
        </div>
      </div>

      {canCare && (
        <div className="grid grid-cols-2 items-end gap-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-800 md:grid-cols-6">
          <div>
            <Label className="mb-1.5 block text-xs">Kind</Label>
            <Select
              value={kind}
              onValueChange={(next) => {
                setKind(next as "Intake" | "Output");
                setType(next === "Intake" ? "Oral" : "Urine");
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Intake">Intake</SelectItem>
                <SelectItem value="Output">Output</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Type</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {types.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block text-xs">Amount (ml)</Label>
            <Input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="250" />
          </div>
          <div className="col-span-2 md:col-span-2">
            <Label className="mb-1.5 block text-xs">Note (optional)</Label>
            <Input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. NS 500 ml via left arm" />
          </div>
          <Button onClick={() => void save()} disabled={!valid || isSaving} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
            {isSaving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />}
            Record
          </Button>
        </div>
      )}

      {chart.entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 px-6 py-8 text-center text-xs text-gray-500 dark:border-zinc-700 dark:text-zinc-400">
          Nothing recorded in the last 3 days.
        </div>
      ) : (
        <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
          {chart.entries.map((entry) => (
            <div key={entry.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <Badge
                variant="outline"
                className={`px-1.5 py-0 text-[0.625rem] ${
                  entry.kind === "Intake"
                    ? "border-sky-200 text-sky-700 dark:border-sky-900 dark:text-sky-400"
                    : "border-amber-200 text-amber-700 dark:border-amber-900 dark:text-amber-400"
                }`}
              >
                {entry.kind}
              </Badge>
              <span className="text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                {entry.amountMl} ml
              </span>
              <span className="text-gray-600 dark:text-zinc-400">{entry.type}</span>
              {entry.note && <span className="hidden truncate text-xs text-gray-500 md:block">{entry.note}</span>}
              <span className="ml-auto whitespace-nowrap text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                {ioTimeLabel(entry.shift, entry.recordedAt)} · {entry.recordedByName}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{describeBalance(chart.last24h)} over the last 24 hours.</p>
    </div>
  );
}

// ── Care plans ──

function CarePlans({ admissionId, canCare }: { admissionId: string; canCare: boolean }) {
  const [plans, setPlans] = useState<CarePlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editor, setEditor] = useState<{ plan: CarePlan | null } | null>(null);
  const [resolveTarget, setResolveTarget] = useState<CarePlan | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [form, setForm] = useState({ problem: "", goal: "", interventions: "", reviewDue: "" });
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setPlans(await ipdNursingService.listCarePlans(admissionId));
    } catch (error) {
      console.error("Failed to load care plans", error);
      setFailed(true);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openEditor = (plan: CarePlan | null) => {
    setForm({
      problem: plan?.problem ?? "",
      goal: plan?.goal ?? "",
      interventions: plan?.interventions ?? "",
      reviewDue: plan?.reviewDue ?? "",
    });
    setEditor({ plan });
  };

  const valid = form.problem.trim().length >= 3 && form.goal.trim().length >= 3 && form.interventions.trim().length >= 3;

  const run = async (work: () => Promise<void>, failure: string) => {
    setIsSaving(true);
    try {
      await work();
      await load();
    } catch (error) {
      toast.error(errorText(error, failure));
    } finally {
      setIsSaving(false);
    }
  };

  const save = () =>
    run(async () => {
      const payload = {
        problem: form.problem.trim(),
        goal: form.goal.trim(),
        interventions: form.interventions.trim(),
        reviewDue: form.reviewDue || undefined,
      };
      if (editor?.plan) await ipdNursingService.updateCarePlan(editor.plan.id, payload);
      else await ipdNursingService.createCarePlan(admissionId, payload);
      toast.success(editor?.plan ? "Care plan updated." : "Care plan added.");
      setEditor(null);
    }, "Could not save the care plan.");

  const resolve = () =>
    run(async () => {
      if (!resolveTarget) return;
      await ipdNursingService.resolveCarePlan(resolveTarget.id, resolutionNote.trim() || undefined);
      toast.success("Care plan resolved.");
      setResolveTarget(null);
      setResolutionNote("");
    }, "Could not resolve the care plan.");

  if (failed && !plans) {
    return (
      <Button variant="outline" size="sm" onClick={() => void load()}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Could not load care plans. Try again
      </Button>
    );
  }
  if (!plans) return <Loading label="Loading care plans..." />;

  const active = plans.filter((p) => p.status === "Active");
  const resolved = plans.filter((p) => p.status === "Resolved");

  const card = (plan: CarePlan) => (
    <div key={plan.id} className="px-4 py-3">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {plan.problem}
            </span>
            {plan.status === "Resolved" ? (
              <Badge variant="outline" className="border-emerald-200 px-1.5 py-0 text-[0.625rem] text-emerald-700 dark:border-emerald-900 dark:text-emerald-400">
                <CheckCircle2 className="mr-0.5 h-3 w-3" /> Resolved
              </Badge>
            ) : plan.isReviewOverdue ? (
              <Badge variant="outline" className="border-red-200 px-1.5 py-0 text-[0.625rem] text-red-600 dark:border-red-900 dark:text-red-400">
                <AlertTriangle className="mr-0.5 h-3 w-3" /> Review overdue
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-gray-700 dark:text-zinc-300">
            <span className="text-gray-500">Goal:</span> {plan.goal}
          </p>
          <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-700 dark:text-zinc-300">
            <span className="text-gray-500">Nursing actions:</span> {plan.interventions}
          </p>
          <p className="mt-1 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
            {plan.createdByName} · {when(plan.createdAt)}
            {plan.reviewDue && plan.status === "Active" ? ` · review by ${plan.reviewDue}` : ""}
            {plan.resolvedAt ? ` · resolved by ${plan.resolvedByName} ${when(plan.resolvedAt)}` : ""}
            {plan.resolutionNote ? ` · ${plan.resolutionNote}` : ""}
          </p>
        </div>
        {canCare && plan.status === "Active" && (
          <div className="flex gap-1.5">
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => openEditor(plan)} disabled={isSaving}>
              <Pencil className="mr-1 h-3 w-3" /> Edit
            </Button>
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { setResolutionNote(""); setResolveTarget(plan); }} disabled={isSaving}>
              <CheckCircle2 className="mr-1 h-3 w-3" /> Resolve
            </Button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-600 dark:text-zinc-400">The patient&apos;s nursing problems, what the goal is, and what nurses will do about it.</p>
        {canCare && (
          <Button size="sm" onClick={() => openEditor(null)} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Add care plan
          </Button>
        )}
      </div>
      {plans.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 px-6 py-8 text-center text-xs text-gray-500 dark:border-zinc-700 dark:text-zinc-400">
          No care plans yet.
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">{active.map(card)}</div>
          )}
          {resolved.length > 0 && (
            <div>
              <p className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
                RESOLVED ({resolved.length})
              </p>
              <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">{resolved.map(card)}</div>
            </div>
          )}
        </>
      )}

      <Dialog open={editor !== null} onOpenChange={(next) => !next && !isSaving && setEditor(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editor?.plan ? "Edit care plan" : "Add a care plan"}</DialogTitle>
            <DialogDescription>One problem, the goal for it, and what nurses will do.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="mb-1.5 block text-xs">Problem <span className="text-red-500">*</span></Label>
              <Input maxLength={200} value={form.problem} onChange={(e) => setForm((f) => ({ ...f, problem: e.target.value }))} placeholder="e.g. Risk of falls" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Goal <span className="text-red-500">*</span></Label>
              <Input maxLength={300} value={form.goal} onChange={(e) => setForm((f) => ({ ...f, goal: e.target.value }))} placeholder="e.g. No falls during this admission" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Nursing actions <span className="text-red-500">*</span></Label>
              <Textarea rows={4} maxLength={4000} value={form.interventions} onChange={(e) => setForm((f) => ({ ...f, interventions: e.target.value }))} placeholder="e.g. Bed rails up. Call bell within reach. Help to the bathroom." />
            </div>
            <div className="max-w-xs">
              <Label className="mb-1.5 block text-xs">Review by (optional)</Label>
              <Input type="date" value={form.reviewDue} onChange={(e) => setForm((f) => ({ ...f, reviewDue: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditor(null)} disabled={isSaving}>Cancel</Button>
            <Button onClick={() => void save()} disabled={!valid || isSaving} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resolveTarget !== null} onOpenChange={(next) => !next && !isSaving && setResolveTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Resolve this care plan</DialogTitle>
            <DialogDescription>{resolveTarget?.problem}. It stays on the record as resolved.</DialogDescription>
          </DialogHeader>
          <Textarea rows={2} maxLength={300} value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} placeholder="Outcome (optional), e.g. Walking independently" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setResolveTarget(null)} disabled={isSaving}>Cancel</Button>
            <Button onClick={() => void resolve()} disabled={isSaving} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
              Resolve
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Handover ──

function HandoverSection({ admissionId, canCare }: { admissionId: string; canCare: boolean }) {
  const [list, setList] = useState<Handover[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState({ situation: "", background: "", assessment: "", recommendation: "" });
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canDictate = canCare && !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:ipd.ai:use");
  const [dictating, setDictating] = useState(false);
  // Set when the text came from a dictation, so the saved handover points back at the draft.
  const [aiDraftId, setAiDraftId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setList(await ipdNursingService.listHandovers(admissionId));
    } catch (error) {
      console.error("Failed to load handovers", error);
      setFailed(true);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const prepare = async () => {
    setIsPreparing(true);
    try {
      const draft = await ipdNursingService.handoverDraft(admissionId);
      setForm({ situation: draft.situation, background: draft.background, assessment: draft.assessment, recommendation: draft.recommendation });
      setAiDraftId(null);
      setOpen(true);
    } catch (error) {
      toast.error(errorText(error, "Could not prepare the handover."));
    } finally {
      setIsPreparing(false);
    }
  };

  const send = async () => {
    setIsSaving(true);
    try {
      await ipdNursingService.createHandover(admissionId, {
        situation: form.situation.trim(),
        background: form.background.trim() || undefined,
        assessment: form.assessment.trim() || undefined,
        recommendation: form.recommendation.trim() || undefined,
        ...(aiDraftId ? { aiDraftId } : {}),
      });
      toast.success("Handover recorded.");
      setOpen(false);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not record the handover."));
    } finally {
      setIsSaving(false);
    }
  };

  const acknowledge = async (id: string) => {
    try {
      await ipdNursingService.acknowledgeHandover(id);
      toast.success("Handover acknowledged.");
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not acknowledge the handover."));
    }
  };

  if (failed && !list) {
    return (
      <Button variant="outline" size="sm" onClick={() => void load()}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Could not load handovers. Try again
      </Button>
    );
  }
  if (!list) return <Loading label="Loading handovers..." />;

  const sbar = [
    ["Situation", "situation"],
    ["Background", "background"],
    ["Assessment", "assessment"],
    ["Recommendation", "recommendation"],
  ] as const;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-gray-600 dark:text-zinc-400">
          At the end of a shift, hand the patient over. The next nurse acknowledges it.
        </p>
        {canCare && (
          <Button size="sm" onClick={() => void prepare()} disabled={isPreparing} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
            {isPreparing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1 h-3.5 w-3.5" />}
            New handover
          </Button>
        )}
      </div>

      {list.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-300 px-6 py-8 text-center text-xs text-gray-500 dark:border-zinc-700 dark:text-zinc-400">
          No handovers yet.
        </div>
      ) : (
        <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
          {list.map((h) => (
            <div key={h.id} className="px-4 py-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="px-1.5 py-0 text-[0.625rem]">{h.shift} shift</Badge>
                <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{h.fromName}</span>
                <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{when(h.handedOverAt)}</span>
                {h.acknowledgedAt ? (
                  <Badge variant="outline" className="border-emerald-200 px-1.5 py-0 text-[0.625rem] text-emerald-700 dark:border-emerald-900 dark:text-emerald-400">
                    <CheckCircle2 className="mr-0.5 h-3 w-3" /> Acknowledged by {h.acknowledgedByName} · {when(h.acknowledgedAt)}
                  </Badge>
                ) : (
                  <>
                    <Badge variant="outline" className="border-amber-200 px-1.5 py-0 text-[0.625rem] text-amber-700 dark:border-amber-900 dark:text-amber-400">
                      Waiting to be acknowledged
                    </Badge>
                    {canCare && (
                      <Button size="sm" variant="outline" className="ml-auto h-7 text-xs" onClick={() => void acknowledge(h.id)}>
                        Acknowledge
                      </Button>
                    )}
                  </>
                )}
              </div>
              <dl className="space-y-1.5">
                {sbar.map(([label, key]) =>
                  h[key] ? (
                    <div key={key}>
                      <dt className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500">{label}</dt>
                      <dd className="whitespace-pre-wrap text-sm text-gray-700 dark:text-zinc-300">{h[key]}</dd>
                    </div>
                  ) : null,
                )}
              </dl>
            </div>
          ))}
        </div>
      )}

      {dictating && (
        <AiScribeDialog
          admissionId={admissionId}
          useCase="ipd_handover"
          open
          onClose={() => setDictating(false)}
          onHandover={(values) => {
            setForm({ situation: values.situation, background: values.background, assessment: values.assessment, recommendation: values.recommendation });
            setAiDraftId(values.draftId);
          }}
        />
      )}

      <Dialog open={open} onOpenChange={(next) => !next && !isSaving && setOpen(false)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Shift handover</DialogTitle>
            <DialogDescription>
              Pre-filled from the chart. Correct anything that is wrong and add your recommendation for the next shift.
            </DialogDescription>
          </DialogHeader>
          {canDictate && (
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setDictating(true)} disabled={isSaving}>
              <Mic className="mr-1.5 h-3.5 w-3.5" /> Dictate handover
            </Button>
          )}
          <div className="space-y-3">
            {sbar.map(([label, key]) => (
              <div key={key}>
                <Label className="mb-1.5 block text-xs">
                  {label} {key === "situation" && <span className="text-red-500">*</span>}
                </Label>
                <Textarea
                  rows={key === "situation" ? 2 : 3}
                  maxLength={3000}
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  placeholder={key === "recommendation" ? "e.g. Review pain at 2 pm. Repeat vitals in 1 hour." : undefined}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={isSaving}>Cancel</Button>
            <Button onClick={() => void send()} disabled={isSaving || form.situation.trim().length < 3} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
              Hand over
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
