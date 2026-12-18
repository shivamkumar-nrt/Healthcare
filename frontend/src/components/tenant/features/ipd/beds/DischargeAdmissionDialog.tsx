"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, CircleAlert, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import {
  IPD_DISCHARGE_OUTCOMES,
  ipdAdmissionsService,
  type AdmissionResponseDto,
  type IpdBedStays,
  type IpdDischargeOutcome,
} from "@/services/ipd-admissions.service";
import { ipdDischargeService, type DischargeWorkflow } from "@/services/ipd-discharge.service";
import { BedStaysTable } from "./BedStaysTable";

export interface DischargeTarget {
  admissionId: string;
  admissionNumber: string;
  patientName: string;
  bedLabel: string;
}

export function dischargeTargetFromAdmission(
  admission: AdmissionResponseDto,
): DischargeTarget {
  return {
    admissionId: admission.id,
    admissionNumber: admission.admissionNumber,
    patientName: admission.patientName,
    bedLabel: `${admission.ward} / ${admission.bedNumber}`,
  };
}

const OUTCOME_LABELS: Record<IpdDischargeOutcome, { title: string; hint: string }> = {
  Discharged: { title: "Discharged", hint: "Treatment complete, going home" },
  LAMA: { title: "LAMA", hint: "Left against medical advice" },
  Transferred: { title: "Referred out", hint: "Transferred to another hospital" },
  Expired: { title: "Expired", hint: "The patient has died" },
};

function nowLocalInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Ends an admission. Shows what still stands in the way, then closes the stay,
 * stops the open orders and sends the bed to housekeeping. A blocking item can
 * only be passed with a reason, which is kept on the record.
 */
export function DischargeAdmissionDialog({
  target,
  onClose,
  onDischarged,
}: {
  target: DischargeTarget | null;
  onClose: () => void;
  onDischarged: (admission: AdmissionResponseDto) => void;
}) {
  const [outcome, setOutcome] = useState<IpdDischargeOutcome>("Discharged");
  const [dischargedOn, setDischargedOn] = useState(nowLocalInput());
  const [timeOfDeath, setTimeOfDeath] = useState(nowLocalInput());
  const [causeOfDeath, setCauseOfDeath] = useState("");
  const [certificateRef, setCertificateRef] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [stays, setStays] = useState<IpdBedStays | null>(null);
  const [workflow, setWorkflow] = useState<DischargeWorkflow | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setOutcome("Discharged");
    setDischargedOn(nowLocalInput());
    setTimeOfDeath(nowLocalInput());
    setCauseOfDeath("");
    setCertificateRef("");
    setOverrideReason("");
    setStays(null);
    ipdAdmissionsService
      .getBedStays(target.admissionId)
      .then(setStays)
      .catch(() => setStays(null));
  }, [target]);

  // What blocks a discharge depends on how the patient is leaving.
  const admissionId = target?.admissionId;
  useEffect(() => {
    if (!admissionId) return;
    setWorkflow(null);
    ipdDischargeService
      .workflow(admissionId, outcome)
      .then(setWorkflow)
      .catch(() => setWorkflow(null));
  }, [admissionId, outcome]);

  const blocked = workflow ? workflow.clearances.filter((c) => c.blocking && c.status === "blocked") : [];
  const needsReason = blocked.length > 0;
  const reasonOk = !needsReason || overrideReason.trim().length >= 10;
  const deathOk = outcome !== "Expired" || (!!timeOfDeath && causeOfDeath.trim().length >= 3);

  const submit = async () => {
    if (!target) return;
    setIsSaving(true);
    try {
      const result = await ipdAdmissionsService.dischargeAdmission(target.admissionId, {
        outcome,
        dischargedOn: new Date(dischargedOn).toISOString(),
        ...(outcome === "Expired"
          ? {
              timeOfDeath: new Date(timeOfDeath).toISOString(),
              causeOfDeath: causeOfDeath.trim(),
              ...(certificateRef.trim() ? { deathCertificateRef: certificateRef.trim() } : {}),
            }
          : {}),
        ...(needsReason ? { overrideReason: overrideReason.trim() } : {}),
      });
      toast.success(`${target.patientName} ${outcome === "Expired" ? "marked as expired" : "discharged"}. ${target.bedLabel} is now with housekeeping.`);
      onDischarged(result);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Discharge failed");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Discharge patient</DialogTitle>
          <DialogDescription>
            {target ? `${target.patientName} · ${target.admissionNumber} · ${target.bedLabel}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div>
            <Label className="mb-1.5 block text-xs">Outcome</Label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {IPD_DISCHARGE_OUTCOMES.map((value) => {
                const active = value === outcome;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setOutcome(value)}
                    className={`rounded-lg border p-2.5 text-left transition-all ${
                      active
                        ? "ring-2 ring-offset-1 dark:ring-offset-black"
                        : "border-gray-200 hover:border-gray-400 dark:border-zinc-800"
                    }`}
                    style={active ? { borderColor: "var(--brand-primary)", ["--tw-ring-color" as string]: "var(--brand-primary)" } : undefined}
                  >
                    <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                      {OUTCOME_LABELS[value].title}
                    </div>
                    <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                      {OUTCOME_LABELS[value].hint}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-w-60">
            <Label className="mb-1.5 block text-xs">Discharge time</Label>
            <Input
              type="datetime-local"
              value={dischargedOn}
              max={nowLocalInput()}
              onChange={(e) => setDischargedOn(e.target.value)}
            />
          </div>

          {outcome === "Expired" && (
            <div className="grid gap-3 rounded-lg border border-gray-200 p-3 dark:border-zinc-800 sm:grid-cols-2">
              <div>
                <Label className="mb-1.5 block text-xs">Time of death</Label>
                <Input type="datetime-local" value={timeOfDeath} max={nowLocalInput()} onChange={(e) => setTimeOfDeath(e.target.value)} />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Death certificate no. (optional)</Label>
                <Input value={certificateRef} maxLength={80} onChange={(e) => setCertificateRef(e.target.value)} />
              </div>
              <div className="sm:col-span-2">
                <Label className="mb-1.5 block text-xs">Cause of death</Label>
                <Input value={causeOfDeath} maxLength={300} onChange={(e) => setCauseOfDeath(e.target.value)} />
              </div>
            </div>
          )}

          <div>
            <Label className="mb-1.5 block text-xs">Before the patient leaves</Label>
            {workflow ? (
              <ul className="space-y-1.5">
                {workflow.clearances.map((c) => (
                  <li key={c.key} className="flex items-start gap-2 text-xs">
                    {c.status === "clear" ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : c.status === "blocked" ? (
                      <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                    ) : (
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" />
                    )}
                    <span className="text-gray-700 dark:text-zinc-300">
                      <b style={{ fontWeight: 600 }}>{c.label}.</b> {c.detail}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-gray-500 dark:text-zinc-400">Checking the chart...</p>
            )}
            {workflow && workflow.ordersToStop > 0 && (
              <p className="mt-2 text-xs text-gray-600 dark:text-zinc-400">
                {workflow.ordersToStop} active order{workflow.ordersToStop === 1 ? "" : "s"} will be stopped.
              </p>
            )}
          </div>

          {needsReason && (
            <div>
              <Label className="mb-1.5 block text-xs">Why is the patient leaving with these still open?</Label>
              <Textarea
                value={overrideReason}
                maxLength={500}
                placeholder="At least 10 characters. This is kept on the record."
                onChange={(e) => setOverrideReason(e.target.value)}
              />
            </div>
          )}

          <div>
            <Label className="mb-1.5 block text-xs">Bed charges (as of now)</Label>
            {stays ? (
              <BedStaysTable stays={stays} compact />
            ) : (
              <p className="text-xs text-gray-500 dark:text-zinc-400">Loading bed charges...</p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={isSaving || !workflow || !reasonOk || !deathOk}
            style={{ backgroundColor: "var(--brand-primary)" }}
            className="text-white"
          >
            {isSaving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {needsReason ? "Discharge anyway" : "Confirm discharge"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
