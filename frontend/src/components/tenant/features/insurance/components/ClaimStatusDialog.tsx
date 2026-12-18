"use client";

import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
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
  insuranceClaimsService,
  type InsuranceClaimDetail,
} from "@/services/insurance-claims.service";
import {
  CLAIM_STATUS_ACTION_LABELS,
  createStatusChangeSchema,
  formatRupees,
  toStatusChangePayload,
  type ClaimStatus,
  type StatusChangeValues,
} from "../insurance-claims.helpers";

const REMARKS_LABEL: Partial<Record<ClaimStatus, string>> = {
  query_raised: "Insurer's query",
  rejected: "Reason for rejection",
};

/** Records the insurer's decision or the next step on a claim. */
export function ClaimStatusDialog({
  claim,
  status,
  onClose,
  onUpdated,
}: {
  claim: InsuranceClaimDetail;
  status: ClaimStatus | null;
  onClose: () => void;
  onUpdated: (claim: InsuranceClaimDetail) => void;
}) {
  const schema = useMemo(
    () =>
      createStatusChangeSchema({
        claimedAmount: claim.claimedAmount,
        approvedAmount: claim.approvedAmount,
      }),
    [claim.claimedAmount, claim.approvedAmount],
  );

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<StatusChangeValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      status: status ?? "submitted",
      approvedAmount: "",
      settledAmount: "",
      settlementReference: "",
      remarks: "",
    },
  });

  useEffect(() => {
    if (!status) return;
    reset({
      status,
      approvedAmount:
        status === "approved" ? String(claim.claimedAmount) : "",
      settledAmount:
        status === "settled"
          ? String(claim.approvedAmount ?? claim.claimedAmount)
          : "",
      settlementReference: "",
      remarks: "",
    });
  }, [status, claim.claimedAmount, claim.approvedAmount, reset]);

  const onSubmit = async (values: StatusChangeValues) => {
    try {
      const updated = await insuranceClaimsService.changeStatus(
        claim.id,
        toStatusChangePayload(values),
      );
      toast.success(`Claim ${updated.claimNumber} updated`);
      onUpdated(updated);
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to update the claim";
      if (/approved amount/i.test(message)) {
        setError("approvedAmount", { type: "server", message });
      } else if (/settled amount/i.test(message)) {
        setError("settledAmount", { type: "server", message });
      } else if (/reason|query/i.test(message)) {
        setError("remarks", { type: "server", message });
      } else {
        setError("root", { type: "server", message });
      }
      toast.error(message);
    }
  };

  if (!status) return null;
  const needsApproved = status === "approved" || status === "partially_approved";
  const needsSettlement = status === "settled";
  const remarksRequired = status === "rejected" || status === "query_raised";

  return (
    <Dialog open onOpenChange={(open) => (!open && !isSubmitting ? onClose() : undefined)}>
      <DialogContent
        onInteractOutside={(event) => event.preventDefault()}
        className="sm:max-w-lg bg-white dark:bg-black border-gray-200 dark:border-zinc-800"
      >
        <DialogHeader>
          <DialogTitle>{CLAIM_STATUS_ACTION_LABELS[status]}</DialogTitle>
          <DialogDescription>
            {claim.claimNumber} · Claimed {formatRupees(claim.claimedAmount)}
            {claim.approvedAmount !== null ? ` · Approved ${formatRupees(claim.approvedAmount)}` : ""}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          {errors.root?.message ? (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900/60 dark:bg-red-950/30">
              {errors.root.message}
            </p>
          ) : null}

          {needsApproved ? (
            <div>
              <Label htmlFor="status-approved" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                Approved Amount ({"₹"}) {status === "partially_approved" ? <span className="text-red-500">*</span> : null}
              </Label>
              <Input
                id="status-approved"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                aria-invalid={Boolean(errors.approvedAmount) || undefined}
                {...register("approvedAmount")}
              />
              {errors.approvedAmount?.message ? (
                <p className="mt-1 text-xs text-red-500">{errors.approvedAmount.message}</p>
              ) : null}
            </div>
          ) : null}

          {needsSettlement ? (
            <>
              <div>
                <Label htmlFor="status-settled" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Settled Amount ({"₹"})
                </Label>
                <Input
                  id="status-settled"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  aria-invalid={Boolean(errors.settledAmount) || undefined}
                  {...register("settledAmount")}
                />
                {errors.settledAmount?.message ? (
                  <p className="mt-1 text-xs text-red-500">{errors.settledAmount.message}</p>
                ) : null}
              </div>
              <div>
                <Label htmlFor="status-reference" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Settlement Reference (UTR)
                </Label>
                <Input id="status-reference" placeholder="e.g. UTR123456789" {...register("settlementReference")} />
              </div>
            </>
          ) : null}

          <div>
            <Label htmlFor="status-remarks" className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
              {REMARKS_LABEL[status] ?? "Remarks"} {remarksRequired ? <span className="text-red-500">*</span> : null}
            </Label>
            <Textarea
              id="status-remarks"
              rows={3}
              placeholder="TPA / insurer notes"
              aria-invalid={Boolean(errors.remarks) || undefined}
              {...register("remarks")}
            />
            {errors.remarks?.message ? (
              <p className="mt-1 text-xs text-red-500">{errors.remarks.message}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
