"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2, Lock, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { confirmAction } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  ipdOtService,
  OT_ANAESTHESIA_TYPES,
  OT_PHASES,
  OT_ROLE_LABELS,
  type OtAnaesthesiaType,
  type OtCase,
  type OtChecklistDefinitions,
  type OtPhase,
} from "@/services/ipd-ot.service";
import { checklistProgress, itemsToSave, phaseEditable, STATUS_LABELS, timeRange, validCharge } from "./ot.helpers";
import { OtRecoveryPanel } from "./OtRecoveryPanel";
import { ScheduleOtDialog } from "./ScheduleOtDialog";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const STATUS_TONE: Record<string, string> = {
  Scheduled: "border-sky-200 bg-sky-500/10 text-sky-700 dark:border-sky-900 dark:text-sky-400",
  InProgress: "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900 dark:text-amber-400",
  Completed: "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400",
  Cancelled: "border-gray-300 bg-gray-500/10 text-gray-600 dark:border-zinc-700 dark:text-zinc-400",
};

interface ChargeDraft {
  description: string;
  qty: string;
  rate: string;
  gstPercent: string;
}

/**
 * One surgery: the team, the three safety checklists, the anaesthesia and
 * theatre records, and finishing the case with any theatre charges. What can be
 * done depends on where the case is: a checklist can only be ticked in its own
 * part of the case, and a completed or cancelled case is read-only.
 */
export function OtCaseDialog({
  caseId,
  open,
  onClose,
  onChanged,
}: {
  caseId: string;
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  const canSchedule = has("tenant:ipd.ot:schedule");
  const canRecord = has("tenant:ipd.ot:record");

  const [item, setItem] = useState<OtCase | null>(null);
  const [definitions, setDefinitions] = useState<OtChecklistDefinitions | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [ticks, setTicks] = useState<Partial<Record<OtPhase, Record<string, boolean>>>>({});

  const load = useCallback(async () => {
    try {
      const [loaded, defs] = await Promise.all([ipdOtService.get(caseId), ipdOtService.checklists()]);
      setItem(loaded);
      setDefinitions(defs);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [caseId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const run = async (work: () => Promise<OtCase>, success?: string) => {
    setBusy(true);
    try {
      const next = await work();
      setItem(next);
      if (success) toast.success(success);
      onChanged();
      return next;
    } catch (error) {
      toast.error(errorText(error, "That did not work."));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const cancelSurgery = async (target: OtCase, reason: string) => {
    const confirmed = await confirmAction({
      title: `Cancel surgery ${target.procedureName} for ${target.patientName}?`,
      description: `Reason: "${reason}". The case is marked cancelled and becomes read-only. This cannot be undone.`,
      confirmLabel: "Cancel surgery",
      cancelLabel: "Keep surgery",
    });
    if (!confirmed) return;
    if (await run(() => ipdOtService.cancel(target.id, reason), "Surgery cancelled.")) setCancelReason(null);
  };

  const status = item?.status;
  const final = status === "Completed" || status === "Cancelled";

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
          {failed && !item ? (
            <>
              <DialogHeader>
                <DialogTitle>Surgery</DialogTitle>
                <DialogDescription>Could not load this surgery.</DialogDescription>
              </DialogHeader>
              <Button variant="outline" onClick={() => void load()}>
                Try again
              </Button>
            </>
          ) : !item || !definitions ? (
            <p className="flex items-center gap-2 py-8 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading...
            </p>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  {item.procedureName}
                  <span className={`rounded-full border px-2 py-px text-[0.6875rem] ${STATUS_TONE[item.status]}`}>{STATUS_LABELS[item.status]}</span>
                  {item.priority !== "Elective" && (
                    <span className="rounded-full border border-rose-200 bg-rose-500/10 px-2 py-px text-[0.6875rem] text-rose-700 dark:border-rose-900 dark:text-rose-400">{item.priority}</span>
                  )}
                </DialogTitle>
                <DialogDescription>
                  {item.patientName} · {item.admissionNumber} · {item.ward}/{item.bedNumber} · {item.roomName} · {when(item.scheduledStart)} ({timeRange(item.scheduledStart, item.scheduledEnd)})
                </DialogDescription>
              </DialogHeader>

              <Tabs defaultValue="overview" className="w-full">
                <TabsList className="flex h-auto w-full flex-wrap justify-start">
                  <TabsTrigger value="overview">Overview</TabsTrigger>
                  <TabsTrigger value="checklists">Checklists</TabsTrigger>
                  <TabsTrigger value="anaesthesia">Anaesthesia</TabsTrigger>
                  <TabsTrigger value="theatre">Theatre record</TabsTrigger>
                  <TabsTrigger value="finish">{final ? "Outcome" : "Finish"}</TabsTrigger>
                  {status === "Completed" && <TabsTrigger value="recovery">Recovery</TabsTrigger>}
                </TabsList>

                <TabsContent value="overview" className="space-y-4 pt-3">
                  <div>
                    <h4 className="mb-1.5 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>TEAM</h4>
                    {item.team.length === 0 ? (
                      <p className="text-xs text-gray-500 dark:text-zinc-400">No team chosen yet.</p>
                    ) : (
                      <ul className="grid gap-1 text-sm sm:grid-cols-2">
                        {item.team.map((member) => (
                          <li key={`${member.role}-${member.userId}`} className="text-gray-900 dark:text-white">
                            <span className="text-xs text-gray-500 dark:text-zinc-400">{OT_ROLE_LABELS[member.role]}: </span>
                            {member.name}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <p className="text-xs text-gray-600 dark:text-zinc-400">
                    Anaesthesia: {item.anaesthesiaType ?? "not decided"}
                    {item.notes ? ` · ${item.notes}` : ""}
                  </p>
                  {item.status === "Cancelled" && <p className="text-sm text-gray-700 dark:text-zinc-300">Cancelled: {item.cancelReason}</p>}
                  {item.startedAt && <p className="text-xs text-gray-600 dark:text-zinc-400">In theatre from {when(item.startedAt)}{item.endedAt ? ` to ${when(item.endedAt)}` : ""}.</p>}

                  {item.status === "Scheduled" && (
                    <div className="space-y-2">
                      {item.startProblem && (
                        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Cannot start yet: {item.startProblem}.
                        </p>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {canRecord && (
                          <Button size="sm" onClick={() => void run(() => ipdOtService.start(item.id), "The case has started.")} disabled={busy || !!item.startProblem} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                            Start the case
                          </Button>
                        )}
                        {canSchedule && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => setEditing(true)} disabled={busy}>
                              Change booking
                            </Button>
                            <Button size="sm" variant="outline" className="text-red-600 dark:text-red-400" onClick={() => setCancelReason("")} disabled={busy}>
                              Cancel surgery
                            </Button>
                          </>
                        )}
                      </div>
                      {cancelReason !== null && (
                        <div className="space-y-2 rounded-md border border-gray-200 p-3 dark:border-zinc-800">
                          <Label className="block text-xs">Why is it cancelled?</Label>
                          <Input aria-label="Cancel reason" value={cancelReason} maxLength={300} onChange={(e) => setCancelReason(e.target.value)} />
                          <div className="flex gap-2">
                            <Button size="sm" disabled={busy || cancelReason.trim().length < 3} onClick={() => void cancelSurgery(item, cancelReason.trim())}>
                              Confirm cancel
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setCancelReason(null)}>Keep it</Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="checklists" className="space-y-4 pt-3">
                  {OT_PHASES.map((phase) => {
                    const definition = definitions[phase];
                    const state = item.checklists[phase];
                    const editable = canRecord && phaseEditable(phase, item.status, state);
                    const current = ticks[phase] ?? state?.items ?? {};
                    const progress = checklistProgress(definition, current);
                    return (
                      <section key={phase} className="rounded-lg border border-gray-200 p-3 dark:border-zinc-800">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                            {definition.label}
                          </h4>
                          <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-zinc-400">
                            {state?.completedAt ? (
                              <>
                                <Lock className="h-3 w-3" /> Complete {when(state.completedAt)}
                              </>
                            ) : (
                              `${progress.done}/${progress.total}`
                            )}
                          </span>
                        </div>
                        <ul className="space-y-1.5">
                          {definition.items.map((entry) => (
                            <li key={entry.key} className="flex items-start gap-2 text-sm">
                              <Checkbox
                                id={`${phase}-${entry.key}`}
                                aria-label={entry.label}
                                checked={current[entry.key] === true}
                                disabled={!editable || busy}
                                onCheckedChange={(checked) => setTicks((t) => ({ ...t, [phase]: { ...(t[phase] ?? state?.items ?? {}), [entry.key]: checked === true } }))}
                              />
                              <label htmlFor={`${phase}-${entry.key}`} className="text-gray-800 dark:text-zinc-200">
                                {entry.label}
                              </label>
                            </li>
                          ))}
                        </ul>
                        {editable && (
                          <Button size="sm" className="mt-3" variant="outline" disabled={busy} onClick={() => void run(async () => { const next = await ipdOtService.saveChecklist(item.id, phase, itemsToSave(definition, current)); setTicks((t) => ({ ...t, [phase]: undefined })); return next; }, progress.complete ? "Checklist complete." : "Checklist saved.")}>
                            Save {progress.complete ? "and complete" : "ticks"}
                          </Button>
                        )}
                        {!editable && !state?.completedAt && !final && (
                          <p className="mt-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                            {phase === "preOp" || phase === "signIn" ? "Done before the case starts." : "Done while the case is in progress."}
                          </p>
                        )}
                      </section>
                    );
                  })}
                </TabsContent>

                <TabsContent value="anaesthesia" className="pt-3">
                  <AnaesthesiaForm item={item} editable={canRecord && !final} busy={busy} onSave={(payload) => void run(() => ipdOtService.saveAnaesthesia(item.id, payload), "Anaesthesia record saved.")} />
                </TabsContent>

                <TabsContent value="theatre" className="pt-3">
                  <TheatreForm item={item} editable={canRecord && item.status === "InProgress"} busy={busy} onSave={(payload) => void run(() => ipdOtService.saveIntraOp(item.id, payload), "Theatre record saved.")} />
                </TabsContent>

                <TabsContent value="finish" className="pt-3">
                  <FinishPanel item={item} canRecord={canRecord} busy={busy} onComplete={(payload) => void run(() => ipdOtService.complete(item.id, payload), "Surgery completed.")} />
                </TabsContent>

                {status === "Completed" && (
                  <TabsContent value="recovery" className="pt-3">
                    <OtRecoveryPanel caseId={item.id} canRecord={canRecord} onChanged={onChanged} />
                  </TabsContent>
                )}
              </Tabs>

              <DialogFooter>
                <Button variant="outline" onClick={onClose} disabled={busy}>
                  Close
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
      {editing && item && (
        <ScheduleOtDialog
          open
          editing={item}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            setItem(saved);
            setEditing(false);
            onChanged();
          }}
        />
      )}
    </>
  );
}

// ── Anaesthesia ──

function AnaesthesiaForm({
  item,
  editable,
  busy,
  onSave,
}: {
  item: OtCase;
  editable: boolean;
  busy: boolean;
  onSave: (payload: { anaesthesiaType?: OtAnaesthesiaType; asaGrade?: number; agents?: string; airwayNotes?: string; complications?: string }) => void;
}) {
  const record = item.anaesthesiaRecord;
  const [type, setType] = useState<string>(item.anaesthesiaType ?? "");
  const [asa, setAsa] = useState(record.asaGrade ? String(record.asaGrade) : "");
  const [agents, setAgents] = useState(record.agents ?? "");
  const [airway, setAirway] = useState(record.airwayNotes ?? "");
  const [complications, setComplications] = useState(record.complications ?? "");
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label className="mb-1.5 block text-xs">Type of anaesthesia</Label>
          <Select value={type} onValueChange={setType} disabled={!editable}>
            <SelectTrigger aria-label="Type of anaesthesia">
              <SelectValue placeholder="Choose..." />
            </SelectTrigger>
            <SelectContent>
              {OT_ANAESTHESIA_TYPES.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">ASA grade (1 to 6)</Label>
          <Input aria-label="ASA grade" inputMode="numeric" value={asa} disabled={!editable} onChange={(e) => setAsa(e.target.value)} />
        </div>
      </div>
      <div>
        <Label className="mb-1.5 block text-xs">Agents and doses</Label>
        <Textarea className="min-h-16 text-sm" value={agents} disabled={!editable} maxLength={1000} onChange={(e) => setAgents(e.target.value)} />
      </div>
      <div>
        <Label className="mb-1.5 block text-xs">Airway notes</Label>
        <Textarea className="min-h-14 text-sm" value={airway} disabled={!editable} maxLength={1000} onChange={(e) => setAirway(e.target.value)} />
      </div>
      <div>
        <Label className="mb-1.5 block text-xs">Complications</Label>
        <Textarea className="min-h-14 text-sm" value={complications} disabled={!editable} maxLength={1000} onChange={(e) => setComplications(e.target.value)} />
      </div>
      {editable ? (
        <Button
          size="sm"
          disabled={busy || (asa.trim() !== "" && !(Number(asa) >= 1 && Number(asa) <= 6))}
          onClick={() =>
            onSave({
              ...(type ? { anaesthesiaType: type as OtAnaesthesiaType } : {}),
              ...(asa.trim() ? { asaGrade: Number(asa) } : {}),
              agents,
              airwayNotes: airway,
              complications,
            })
          }
        >
          Save anaesthesia record
        </Button>
      ) : (
        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">This record is final.</p>
      )}
    </div>
  );
}

// ── Theatre record ──

function TheatreForm({
  item,
  editable,
  busy,
  onSave,
}: {
  item: OtCase;
  editable: boolean;
  busy: boolean;
  onSave: (payload: Record<string, unknown>) => void;
}) {
  const r = item.intraOpRecord;
  const [procedure, setProcedure] = useState(r.procedurePerformed ?? "");
  const [swab, setSwab] = useState<string>(r.swabCountCorrect == null ? "" : r.swabCountCorrect ? "yes" : "no");
  const [instruments, setInstruments] = useState<string>(r.instrumentCountCorrect == null ? "" : r.instrumentCountCorrect ? "yes" : "no");
  const [discrepancy, setDiscrepancy] = useState(r.countDiscrepancyNote ?? "");
  const [blood, setBlood] = useState(r.bloodLossMl == null ? "" : String(r.bloodLossMl));
  const [specimens, setSpecimens] = useState(r.specimens ?? "");
  const [findings, setFindings] = useState(r.findings ?? "");
  const [complications, setComplications] = useState(r.complications ?? "");
  const [implants, setImplants] = useState(r.implants ?? []);
  const countsWrong = swab === "no" || instruments === "no";

  const countField = (label: string, value: string, set: (v: string) => void) => (
    <div>
      <Label className="mb-1.5 block text-xs">{label}</Label>
      <Select value={value} onValueChange={set} disabled={!editable}>
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder="Not recorded" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="yes">Correct</SelectItem>
          <SelectItem value="no">Not correct</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div className="space-y-3">
      {!editable && item.status !== "InProgress" && (
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {item.status === "Scheduled" ? "The theatre record is kept once the case is in progress." : "This record is final."}
        </p>
      )}
      <div>
        <Label className="mb-1.5 block text-xs">Procedure performed</Label>
        <Textarea aria-label="Procedure performed" className="min-h-14 text-sm" value={procedure} disabled={!editable} maxLength={1000} onChange={(e) => setProcedure(e.target.value)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {countField("Swab count", swab, setSwab)}
        {countField("Instrument count", instruments, setInstruments)}
      </div>
      {countsWrong && (
        <div>
          <Label className="mb-1.5 block text-xs">A count was not correct: what was done about it?</Label>
          <Textarea aria-label="Count discrepancy" className="min-h-14 text-sm" value={discrepancy} disabled={!editable} maxLength={500} onChange={(e) => setDiscrepancy(e.target.value)} />
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label className="mb-1.5 block text-xs">Blood loss (ml)</Label>
          <Input aria-label="Blood loss" inputMode="numeric" value={blood} disabled={!editable} onChange={(e) => setBlood(e.target.value)} />
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Specimens</Label>
          <Input aria-label="Specimens" value={specimens} disabled={!editable} maxLength={500} onChange={(e) => setSpecimens(e.target.value)} />
        </div>
      </div>
      <div>
        <Label className="mb-1.5 block text-xs">Findings</Label>
        <Textarea className="min-h-16 text-sm" value={findings} disabled={!editable} maxLength={3000} onChange={(e) => setFindings(e.target.value)} />
      </div>
      <div>
        <Label className="mb-1.5 block text-xs">Complications</Label>
        <Textarea className="min-h-14 text-sm" value={complications} disabled={!editable} maxLength={1000} onChange={(e) => setComplications(e.target.value)} />
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <Label className="text-xs">Implants</Label>
          {editable && (
            <Button size="sm" variant="outline" onClick={() => setImplants((list) => [...list, { name: "", serialNumber: "" }])}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Add implant
            </Button>
          )}
        </div>
        {implants.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">None.</p>
        ) : (
          <div className="space-y-2">
            {implants.map((implant, index) => (
              <div key={index} className="flex gap-2">
                <Input aria-label={`Implant ${index + 1}`} className="text-sm" placeholder="Implant" value={implant.name} disabled={!editable} onChange={(e) => setImplants((list) => list.map((x, i) => (i === index ? { ...x, name: e.target.value } : x)))} />
                <Input aria-label={`Serial ${index + 1}`} className="text-sm" placeholder="Serial / batch" value={implant.serialNumber ?? ""} disabled={!editable} onChange={(e) => setImplants((list) => list.map((x, i) => (i === index ? { ...x, serialNumber: e.target.value } : x)))} />
                {editable && (
                  <Button variant="ghost" size="sm" aria-label={`Remove implant ${index + 1}`} onClick={() => setImplants((list) => list.filter((_, i) => i !== index))}>
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
      {editable && (
        <Button
          size="sm"
          disabled={busy || (blood.trim() !== "" && !(Number(blood) >= 0))}
          onClick={() =>
            onSave({
              procedurePerformed: procedure,
              ...(swab ? { swabCountCorrect: swab === "yes" } : {}),
              ...(instruments ? { instrumentCountCorrect: instruments === "yes" } : {}),
              countDiscrepancyNote: countsWrong ? discrepancy : "",
              ...(blood.trim() ? { bloodLossMl: Math.round(Number(blood)) } : {}),
              specimens,
              findings,
              complications,
              implants: implants.filter((i) => i.name.trim()).map((i) => ({ name: i.name.trim(), serialNumber: i.serialNumber?.trim() || undefined })),
            })
          }
        >
          Save theatre record
        </Button>
      )}
    </div>
  );
}

// ── Finish ──

function FinishPanel({
  item,
  canRecord,
  busy,
  onComplete,
}: {
  item: OtCase;
  canRecord: boolean;
  busy: boolean;
  onComplete: (payload: { postOpInstructions?: string; charges?: { description: string; qty: number; rate: number; gstPercent?: number }[] }) => void;
}) {
  const [instructions, setInstructions] = useState(item.postOpInstructions ?? "");
  const [charges, setCharges] = useState<ChargeDraft[]>([]);
  if (item.status === "Completed") {
    return (
      <div className="space-y-2 text-sm">
        <p className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
          <Check className="h-4 w-4" /> Completed {item.endedAt ? when(item.endedAt) : ""}.
          {item.chargesPosted ? " Theatre charges were added to the bill." : ""}
        </p>
        <div>
          <h4 className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>POST-OPERATIVE INSTRUCTIONS</h4>
          <p className="whitespace-pre-wrap text-gray-900 dark:text-white">{item.postOpInstructions || "None given."}</p>
          <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">Place post-operative orders from the Orders tab.</p>
        </div>
      </div>
    );
  }
  if (item.status !== "InProgress") {
    return <p className="text-xs text-gray-500 dark:text-zinc-400">{item.status === "Cancelled" ? "This surgery was cancelled." : "A surgery is completed once it has started."}</p>;
  }
  const chargesOk = charges.every(validCharge);
  return (
    <div className="space-y-4">
      {item.completionProblem && (
        <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Cannot complete yet: {item.completionProblem}.
        </p>
      )}
      <div>
        <Label className="mb-1.5 block text-xs">Post-operative instructions for the ward</Label>
        <Textarea aria-label="Post-operative instructions" className="min-h-20 text-sm" value={instructions} maxLength={3000} disabled={!canRecord} onChange={(e) => setInstructions(e.target.value)} />
      </div>
      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <Label className="text-xs">Charges for the bill (optional)</Label>
          {canRecord && (
            <Button size="sm" variant="outline" onClick={() => setCharges((list) => [...list, { description: "", qty: "1", rate: "", gstPercent: "" }])}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Add charge
            </Button>
          )}
        </div>
        {charges.map((line, index) => (
          <div key={index} className="mb-2 grid grid-cols-2 gap-2 md:grid-cols-6">
            <Input aria-label={`Charge ${index + 1}`} className="col-span-2 text-sm md:col-span-3" placeholder="e.g. Theatre charges" value={line.description} onChange={(e) => setCharges((list) => list.map((x, i) => (i === index ? { ...x, description: e.target.value } : x)))} />
            <Input aria-label={`Rate ${index + 1}`} className="text-sm" inputMode="decimal" placeholder="Rate" value={line.rate} onChange={(e) => setCharges((list) => list.map((x, i) => (i === index ? { ...x, rate: e.target.value } : x)))} />
            <Input aria-label={`GST ${index + 1}`} className="text-sm" inputMode="decimal" placeholder="GST %" value={line.gstPercent} onChange={(e) => setCharges((list) => list.map((x, i) => (i === index ? { ...x, gstPercent: e.target.value } : x)))} />
            <Button variant="ghost" size="sm" aria-label={`Remove charge ${index + 1}`} onClick={() => setCharges((list) => list.filter((_, i) => i !== index))}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">Added to the bill as Procedure charges. Billing can reverse a wrong line.</p>
      </div>
      {canRecord && (
        <Button
          disabled={busy || !!item.completionProblem || !chargesOk}
          className="text-white"
          style={{ backgroundColor: "var(--brand-primary)" }}
          onClick={() => {
            if (!window.confirm("Complete this surgery? It cannot be edited afterwards.")) return;
            onComplete({
              postOpInstructions: instructions,
              ...(charges.length > 0
                ? { charges: charges.map((c) => ({ description: c.description.trim(), qty: Number(c.qty), rate: Number(c.rate), ...(c.gstPercent.trim() ? { gstPercent: Number(c.gstPercent) } : {}) })) }
                : {}),
            });
          }}
        >
          Complete surgery
        </Button>
      )}
    </div>
  );
}
