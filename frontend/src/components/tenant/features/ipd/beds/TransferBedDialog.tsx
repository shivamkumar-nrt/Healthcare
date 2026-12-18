"use client";

import { useEffect, useState } from "react";
import { ArrowRight, BedDouble, Loader2 } from "lucide-react";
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
  ipdAdmissionsService,
  type AdmissionResponseDto,
  type IpdBedResponseDto,
} from "@/services/ipd-admissions.service";
import { BedPicker, describeBed } from "./BedPicker";
import { formatRupees } from "./bed-board.helpers";

export interface TransferTarget {
  admissionId: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  branchId: string;
  bedId: string;
  /** "General Ward / B2", for the header. */
  currentBedLabel: string;
  currentRatePerDay: number;
}

export function transferTargetFromAdmission(
  admission: AdmissionResponseDto,
): TransferTarget {
  return {
    admissionId: admission.id,
    admissionNumber: admission.admissionNumber,
    patientId: admission.patientId,
    patientName: admission.patientName,
    branchId: admission.branchId,
    bedId: admission.bedId,
    currentBedLabel: `${admission.ward} / ${admission.bedNumber}`,
    currentRatePerDay: admission.ratePerDay,
  };
}

function nowLocalInput(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Moves an admitted patient to another bed in the same branch. The old bed
 * goes to housekeeping and the new ward's rate applies from the transfer on.
 */
export function TransferBedDialog({
  target,
  onClose,
  onTransferred,
}: {
  target: TransferTarget | null;
  onClose: () => void;
  onTransferred: (admission: AdmissionResponseDto) => void;
}) {
  const [beds, setBeds] = useState<IpdBedResponseDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [toBed, setToBed] = useState<IpdBedResponseDto | null>(null);
  const [reason, setReason] = useState("");
  const [transferredAt, setTransferredAt] = useState(nowLocalInput());
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setToBed(null);
    setReason("");
    setTransferredAt(nowLocalInput());
    setIsLoading(true);
    ipdAdmissionsService
      .listBeds({ branchId: target.branchId })
      .then(setBeds)
      .catch((error) =>
        toast.error(error instanceof Error ? error.message : "Failed to load beds"),
      )
      .finally(() => setIsLoading(false));
  }, [target]);

  const reasonOk = reason.trim().length >= 3;

  const submit = async () => {
    if (!target || !toBed || !reasonOk) return;
    setIsSaving(true);
    try {
      const result = await ipdAdmissionsService.transferAdmission(target.admissionId, {
        toBedId: toBed.id,
        reason: reason.trim(),
        transferredAt: new Date(transferredAt).toISOString(),
      });
      toast.success(`${target.patientName} moved to ${toBed.wardName} / ${toBed.bedNumber}`);
      onTransferred(result);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Transfer failed");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={!!target} onOpenChange={(open) => !open && !isSaving && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-0 p-0 sm:max-w-3xl">
        <DialogHeader className="border-b border-gray-200 px-5 py-4 dark:border-zinc-800">
          <DialogTitle>Transfer bed</DialogTitle>
          <DialogDescription>
            {target ? `${target.patientName} · ${target.admissionNumber}` : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {target && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 px-3 py-2.5 text-xs dark:bg-zinc-900">
              <span className="flex items-center gap-1.5 text-gray-700 dark:text-zinc-300">
                <BedDouble className="h-3.5 w-3.5" />
                <span style={{ fontWeight: 600 }}>{target.currentBedLabel}</span>
                <span className="text-gray-500">({formatRupees(target.currentRatePerDay)}/day)</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-gray-400" />
              {toBed ? (
                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {toBed.wardName} / {toBed.bedNumber}{" "}
                  <span className="text-gray-500" style={{ fontWeight: 400 }}>
                    ({formatRupees(toBed.ratePerDay)}/day)
                  </span>
                </span>
              ) : (
                <span className="text-gray-500 dark:text-zinc-400">Pick the new bed below</span>
              )}
            </div>
          )}

          <BedPicker
            beds={beds}
            isLoading={isLoading}
            value={toBed?.id ?? ""}
            onChange={setToBed}
            patientId={target?.patientId}
            currentBedId={target?.bedId}
          />

          <div className="grid gap-4 md:grid-cols-[1fr_220px]">
            <div>
              <Label className="mb-1.5 block text-xs">
                Reason <span className="text-red-500">*</span>
              </Label>
              <Textarea
                rows={2}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Shifted to ICU for monitoring / Patient asked for a private room"
              />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Transfer time</Label>
              <Input
                type="datetime-local"
                value={transferredAt}
                max={nowLocalInput()}
                onChange={(e) => setTransferredAt(e.target.value)}
              />
            </div>
          </div>
          {toBed && (
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              New bed: {describeBed(toBed)}. The current bed will go to housekeeping.
            </p>
          )}
        </div>

        <DialogFooter className="border-t border-gray-200 px-5 py-3 dark:border-zinc-800">
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            onClick={submit}
            disabled={!toBed || !reasonOk || isSaving}
            style={{ backgroundColor: "var(--brand-primary)" }}
            className="text-white"
          >
            {isSaving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            Transfer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
