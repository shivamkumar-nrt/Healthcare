"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CalendarPlus,
  CircleAlert,
  Info,
  Loader2,
  Lock,
  LogOut,
  Mic,
  Plus,
  Printer,
  ReceiptText,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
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
import { useAuth } from "@/contexts/AuthContext";
import { AiScribeDialog } from "./AiScribeDialog";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import type { AdmissionResponseDto } from "@/services/ipd-admissions.service";
import {
  DISCHARGE_CONDITIONS,
  ipdDischargeService,
  type DischargeSummary,
  type DischargeWorkflow,
  type FollowUpAppointment,
} from "@/services/ipd-discharge.service";
import {
  buildClearanceCertificateHtml,
  buildDischargeSummaryHtml,
  emptyMedicine,
  formFromSummary,
  mergeDictation,
  outcomeLabel,
  payloadFromForm,
  signProblem,
  type SummaryForm,
} from "./discharge.helpers";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const MED_FIELDS: { key: "name" | "dose" | "route" | "frequency" | "duration" | "instructions"; label: string; wide?: boolean }[] = [
  { key: "name", label: "Medicine", wide: true },
  { key: "dose", label: "Dose" },
  { key: "route", label: "Route" },
  { key: "frequency", label: "Frequency" },
  { key: "duration", label: "Duration" },
  { key: "instructions", label: "Instructions", wide: true },
];

/**
 * Everything about leaving the hospital in one place: the discharge summary
 * (draft, sign, addenda, print), what still stands in the way, and the
 * discharge itself.
 */
export function DischargePanel({
  admission,
  onDischarge,
}: {
  admission: AdmissionResponseDto;
  onDischarge: () => void;
}) {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  const canWrite = has("tenant:ipd.rounds:notes");
  const canSign = has("tenant:ipd.rounds:sign");
  const canDischarge = has("tenant:ipd.admission:discharge");
  const canDictate = canWrite && has("tenant:ipd.ai:use");
  const canSeeCertificate = canDischarge || has("tenant:ipd.billing:read");
  // The front desk books OPD follow-ups too, without the right to discharge.
  const canBookFollowUp = canDischarge || has("tenant:opd.appointment:booking");
  const isActive = admission.status === "Active";
  const [followUp, setFollowUp] = useState<FollowUpAppointment | null>(null);
  const [followUpSlot, setFollowUpSlot] = useState({ appointmentDate: "", startTime: "" });
  const [bookingFollowUp, setBookingFollowUp] = useState(false);

  const [workflow, setWorkflow] = useState<DischargeWorkflow | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<SummaryForm | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [addendum, setAddendum] = useState<string | null>(null);
  const [dictating, setDictating] = useState(false);
  // Set when part of the summary was dictated, so the saved summary points back at the draft.
  const [aiDraftId, setAiDraftId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await ipdDischargeService.workflow(admission.id);
      setWorkflow(data);
      setFailed(false);
      setForm((current) => (current && dirty ? current : formFromSummary(data.summary)));
    } catch {
      setFailed(true);
    }
  }, [admission.id, dirty]);

  useEffect(() => {
    void load();
    // Reload when the admission itself changes (after a discharge) but not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admission.id, admission.status]);

  if (failed && !workflow) {
    return (
      <div className="px-4 py-6 md:px-6">
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Could not load the discharge details. Try again
        </Button>
      </div>
    );
  }
  if (!workflow || !form) {
    return (
      <p className="flex items-center gap-2 px-4 py-6 text-xs text-gray-500 dark:text-zinc-400 md:px-6">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading...
      </p>
    );
  }

  const summary = workflow.summary;
  const signed = summary?.status === "Signed";
  const editable = canWrite && !signed;
  const set = <K extends keyof SummaryForm>(key: K, value: SummaryForm[K]) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
    setDirty(true);
  };

  const run = async <T,>(work: () => Promise<T>, failure: string): Promise<T | null> => {
    setBusy(true);
    try {
      return await work();
    } catch (error) {
      toast.error(errorText(error, failure));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const refreshFrom = (saved: DischargeSummary) => {
    setWorkflow((current) => (current ? { ...current, summary: saved } : current));
    setForm(formFromSummary(saved));
    setDirty(false);
  };

  const save = async () => {
    const saved = await run(
      () => ipdDischargeService.save(admission.id, { ...payloadFromForm(form), ...(aiDraftId ? { aiDraftId } : {}) }),
      "Could not save the summary.",
    );
    if (saved) {
      refreshFrom(saved);
      toast.success("Summary saved");
      void load();
    }
    return saved;
  };

  const startFromChart = async () => {
    const draft = await run(() => ipdDischargeService.draft(admission.id), "Could not read the chart.");
    if (draft) {
      setForm((current) => ({
        ...(current ?? formFromSummary(null)),
        finalDiagnosis: draft.finalDiagnosis,
        hospitalCourse: draft.hospitalCourse,
        dischargeMedications: draft.dischargeMedications,
      }));
      setDirty(true);
      toast.success("Filled in from the chart. Check and edit it before saving.");
    }
  };

  const sign = async () => {
    const problem = signProblem(form);
    if (problem) {
      toast.error(problem);
      return;
    }
    if (!window.confirm("Sign this discharge summary? It is locked afterwards; later corrections are added as addenda.")) return;
    const saved = dirty ? await save() : summary;
    if (!saved) return;
    const signedSummary = await run(() => ipdDischargeService.sign(admission.id), "Could not sign the summary.");
    if (signedSummary) {
      refreshFrom(signedSummary);
      toast.success("Summary signed");
      void load();
    }
  };

  const saveAddendum = async () => {
    if (!addendum || addendum.trim().length < 3) return;
    const updated = await run(() => ipdDischargeService.addAddendum(admission.id, addendum.trim()), "Could not add the addendum.");
    if (updated) {
      refreshFrom(updated);
      setAddendum(null);
      toast.success("Addendum added");
    }
  };

  const print = () => {
    if (!summary) return;
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      toast.error("Allow pop-ups to print the summary.");
      return;
    }
    win.document.write(buildDischargeSummaryHtml(admission, summary));
    win.document.close();
    win.focus();
    win.print();
  };

  /**
   * The certificate comes from the server, which refuses to issue one while
   * anything is owed. That refusal is the useful message here, so it is shown
   * as it arrives rather than replaced with something vaguer.
   */
  const printCertificate = async () => {
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      toast.error("Allow pop-ups to print the certificate.");
      return;
    }
    try {
      const certificate = await ipdDischargeService.clearanceCertificate(admission.id);
      win.document.write(buildClearanceCertificateHtml(certificate));
      win.document.close();
      win.focus();
      win.print();
    } catch (error) {
      win.close();
      toast.error(errorText(error, "Could not issue the clearance certificate."));
    }
  };

  const bookFollowUp = async () => {
    setBookingFollowUp(true);
    try {
      const booked = await ipdDischargeService.bookFollowUp(admission.id, followUpSlot);
      setFollowUp(booked);
      toast.success(`Follow-up booked with ${booked.doctorName}`);
    } catch (error) {
      toast.error(errorText(error, "Could not book the follow-up."));
    } finally {
      setBookingFollowUp(false);
    }
  };

  const fieldClass = "min-h-20 text-sm";
  const dictationDialog = dictating ? (
    <AiScribeDialog
      admissionId={admission.id}
      useCase="ipd_discharge_summary"
      open
      onClose={() => setDictating(false)}
      onDischargeSummary={({ draftId, ...said }) => {
        setForm((current) => (current ? mergeDictation(current, said) : current));
        setAiDraftId(draftId);
        setDirty(true);
        toast.success("Added to the summary. Check it and save the draft.");
      }}
    />
  ) : null;

  return (
    <div className="space-y-6 px-4 py-4 md:px-6 md:py-6">
      {dictationDialog}
      {!isActive && (
        <div className="rounded-lg border border-gray-200 p-3 text-sm dark:border-zinc-800">
          <div className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {outcomeLabel(admission.status)}
            {admission.dischargedOn ? ` · ${when(admission.dischargedOn)}` : ""}
          </div>
          {admission.status === "Expired" && (
            <p className="mt-1 text-xs text-gray-600 dark:text-zinc-400">
              Time of death {admission.timeOfDeath ? when(admission.timeOfDeath) : "not recorded"}. Cause: {admission.causeOfDeath ?? "not recorded"}.
              {admission.deathCertificateRef ? ` Certificate ${admission.deathCertificateRef}.` : ""}
            </p>
          )}
          {admission.dischargeOverrideReason && (
            <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-400">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Discharged with open items. Reason given: {admission.dischargeOverrideReason}
            </p>
          )}
        </div>
      )}

      {isActive && (
        <section>
          <h3 className="mb-2 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Before the patient leaves
          </h3>
          <ul className="space-y-1.5">
            {workflow.clearances.map((c) => (
              <li key={c.key} className="flex items-start gap-2 rounded-md border border-gray-200 px-3 py-2 text-sm dark:border-zinc-800">
                {c.status === "clear" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : c.status === "blocked" ? (
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                )}
                <div>
                  <div className="text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                    {c.label}
                    {c.blocking && c.status === "blocked" && (
                      <span className="ml-2 rounded-full bg-rose-500/10 px-2 py-px text-[0.6875rem] text-rose-700 dark:text-rose-400">Blocks discharge</span>
                    )}
                  </div>
                  <div className="text-xs text-gray-600 dark:text-zinc-400">{c.detail}</div>
                </div>
              </li>
            ))}
          </ul>
          {workflow.ordersToStop > 0 && (
            <p className="mt-2 text-xs text-gray-600 dark:text-zinc-400">
              {workflow.ordersToStop} active order{workflow.ordersToStop === 1 ? "" : "s"} will be stopped when the patient is discharged.
            </p>
          )}
          {canDischarge && (
            <div className="mt-3 flex items-center gap-3">
              <Button onClick={onDischarge} style={{ backgroundColor: "var(--brand-primary)" }} className="text-white">
                <LogOut className="mr-1.5 h-4 w-4" /> Discharge patient
              </Button>
              {!workflow.ready && (
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  Something is still blocking. You can only go ahead by giving a reason.
                </span>
              )}
            </div>
          )}
        </section>
      )}

      {!isActive && admission.status !== "Expired" && (
        <section>
          <h3 className="mb-2 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            After discharge
          </h3>
          <div className="space-y-3 rounded-md border border-gray-200 px-3 py-3 dark:border-zinc-800">
            {canSeeCertificate && (
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" size="sm" onClick={() => void printCertificate()}>
                  <ReceiptText className="mr-1.5 h-4 w-4" /> Clearance certificate
                </Button>
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  Issued only once the final bill is raised and paid.
                </span>
              </div>
            )}

            {canBookFollowUp && (
              <div className="space-y-2 border-t border-gray-200 pt-3 dark:border-zinc-800">
                <Label className="text-xs text-gray-600 dark:text-zinc-400">
                  Book the OPD follow-up
                </Label>
                {followUp ? (
                  <p className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    Booked with {followUp.doctorName} ({followUp.departmentName}) on{" "}
                    {followUp.appointmentDate} at {followUp.startTime}
                    {followUp.tokenNumber ? `, token ${followUp.tokenNumber}` : ""}.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      type="date"
                      aria-label="Follow-up date"
                      className="h-8 w-40 text-sm"
                      value={followUpSlot.appointmentDate}
                      onChange={(e) =>
                        setFollowUpSlot((slot) => ({ ...slot, appointmentDate: e.target.value }))
                      }
                    />
                    <Input
                      type="time"
                      aria-label="Follow-up time"
                      className="h-8 w-28 text-sm"
                      value={followUpSlot.startTime}
                      onChange={(e) =>
                        setFollowUpSlot((slot) => ({ ...slot, startTime: e.target.value }))
                      }
                    />
                    <Button
                      size="sm"
                      onClick={() => void bookFollowUp()}
                      disabled={
                        bookingFollowUp || !followUpSlot.appointmentDate || !followUpSlot.startTime
                      }
                      style={{ backgroundColor: "var(--brand-primary)" }}
                      className="text-white"
                    >
                      {bookingFollowUp ? (
                        <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                      ) : (
                        <CalendarPlus className="mr-1.5 h-4 w-4" />
                      )}
                      Book
                    </Button>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      With {admission.doctorName}, in the same department.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Discharge summary
            {summary && (
              <span
                className={`ml-2 rounded-full border px-2 py-px text-[0.6875rem] ${
                  signed
                    ? "border-emerald-200 bg-emerald-500/10 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400"
                    : "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-900 dark:text-amber-400"
                }`}
              >
                {signed ? "Signed" : "Draft"}
              </span>
            )}
          </h3>
          <div className="flex flex-wrap gap-2">
            {editable && canDictate && (
              <Button variant="outline" size="sm" onClick={() => setDictating(true)} disabled={busy}>
                <Mic className="mr-1.5 h-3.5 w-3.5" /> Dictate
              </Button>
            )}
            {editable && (
              <Button variant="outline" size="sm" onClick={() => void startFromChart()} disabled={busy}>
                <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Fill from chart
              </Button>
            )}
            {summary && (
              <Button variant="outline" size="sm" onClick={print}>
                <Printer className="mr-1.5 h-3.5 w-3.5" /> Print
              </Button>
            )}
          </div>
        </div>

        {signed && (
          <p className="mb-3 flex items-center gap-1.5 text-xs text-gray-600 dark:text-zinc-400">
            <Lock className="h-3.5 w-3.5" /> Signed by {summary?.signedByName}
            {summary?.signedAt ? ` on ${when(summary.signedAt)}` : ""}. It cannot be edited; corrections go in as addenda below.
          </p>
        )}
        {!summary && !canWrite && (
          <p className="text-xs text-gray-500 dark:text-zinc-400">No discharge summary has been written yet.</p>
        )}

        {(summary || canWrite) && (
          <div className="space-y-4">
            <div>
              <Label className="mb-1.5 block text-xs">Final diagnosis</Label>
              <Textarea className={fieldClass} value={form.finalDiagnosis} disabled={!editable} onChange={(e) => set("finalDiagnosis", e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Hospital course</Label>
              <Textarea className="min-h-36 text-sm" value={form.hospitalCourse} disabled={!editable} onChange={(e) => set("hospitalCourse", e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Procedures done</Label>
              <Textarea className={fieldClass} value={form.proceduresDone} disabled={!editable} onChange={(e) => set("proceduresDone", e.target.value)} />
            </div>
            <div className="max-w-60">
              <Label className="mb-1.5 block text-xs">Condition at discharge</Label>
              <Select value={form.conditionAtDischarge} disabled={!editable} onValueChange={(v) => set("conditionAtDischarge", v as SummaryForm["conditionAtDischarge"])}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose..." />
                </SelectTrigger>
                <SelectContent>
                  {DISCHARGE_CONDITIONS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <Label className="text-xs">Medicines on discharge</Label>
                {editable && (
                  <Button variant="outline" size="sm" onClick={() => set("dischargeMedications", [...form.dischargeMedications, emptyMedicine()])}>
                    <Plus className="mr-1 h-3.5 w-3.5" /> Add medicine
                  </Button>
                )}
              </div>
              {form.dischargeMedications.length === 0 ? (
                <p className="text-xs text-gray-500 dark:text-zinc-400">None listed.</p>
              ) : (
                <div className="space-y-2">
                  {form.dischargeMedications.map((med, index) => (
                    <div key={index} className="grid grid-cols-2 gap-2 rounded-md border border-gray-200 p-2 dark:border-zinc-800 md:grid-cols-6">
                      {MED_FIELDS.map((field) => (
                        <Input
                          key={field.key}
                          aria-label={`${field.label} ${index + 1}`}
                          placeholder={field.label}
                          className={`text-sm ${field.wide ? "md:col-span-2" : ""}`}
                          value={med[field.key]}
                          disabled={!editable}
                          onChange={(e) =>
                            set(
                              "dischargeMedications",
                              form.dischargeMedications.map((m, i) => (i === index ? { ...m, [field.key]: e.target.value } : m)),
                            )
                          }
                        />
                      ))}
                      {editable && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="justify-self-start"
                          aria-label={`Remove medicine ${index + 1}`}
                          onClick={() => set("dischargeMedications", form.dischargeMedications.filter((_, i) => i !== index))}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <Label className="mb-1.5 block text-xs">Follow-up</Label>
              <Textarea className={fieldClass} value={form.followUp} disabled={!editable} onChange={(e) => set("followUp", e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Advice for the patient</Label>
              <Textarea className={fieldClass} value={form.instructions} disabled={!editable} onChange={(e) => set("instructions", e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Come back at once if</Label>
              <Textarea className={fieldClass} value={form.redFlags} disabled={!editable} onChange={(e) => set("redFlags", e.target.value)} />
            </div>

            {editable && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void save()} disabled={busy || !dirty}>
                  {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save draft
                </Button>
                {canSign && (
                  <Button onClick={() => void sign()} disabled={busy} style={{ backgroundColor: "var(--brand-primary)" }} className="text-white">
                    <Lock className="mr-1.5 h-4 w-4" /> Sign summary
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {signed && (
        <section>
          <h3 className="mb-2 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Addenda
          </h3>
          {summary && summary.addenda.length > 0 ? (
            <ul className="space-y-2">
              {summary.addenda.map((a) => (
                <li key={a.id} className="rounded-md border-l-2 border-gray-300 pl-3 text-sm dark:border-zinc-700">
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    {a.authorName} · {when(a.createdAt)}
                  </div>
                  <div className="whitespace-pre-wrap text-gray-900 dark:text-white">{a.text}</div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-gray-500 dark:text-zinc-400">No corrections have been added.</p>
          )}
          {canSign &&
            (addendum === null ? (
              <Button variant="outline" size="sm" className="mt-3" onClick={() => setAddendum("")}>
                <Plus className="mr-1 h-3.5 w-3.5" /> Add an addendum
              </Button>
            ) : (
              <div className="mt-3 space-y-2">
                <Textarea className={fieldClass} placeholder="What changed, and why" value={addendum} onChange={(e) => setAddendum(e.target.value)} />
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void saveAddendum()} disabled={busy || addendum.trim().length < 3}>
                    {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Add addendum
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAddendum(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ))}
        </section>
      )}
    </div>
  );
}
