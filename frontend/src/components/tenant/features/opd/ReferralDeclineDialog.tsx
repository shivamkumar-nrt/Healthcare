"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  REFERRAL_DECLINE_REASON_MAX,
  referralDeclineSchema,
  type ReferralDeclineValues,
} from "./referrals.helpers";

/**
 * Declining a referral asks why (QA A220). The reason is required, saved on
 * the referral and sent to the referring doctor with the status notice.
 */
export function ReferralDeclineDialog({
  patientName,
  open,
  onClose,
  onConfirm,
}: {
  patientName: string | null | undefined;
  open: boolean;
  onClose: () => void;
  /** Declines with the reason; the dialog stays open until it settles. */
  onConfirm: (reason: string) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ReferralDeclineValues>({
    resolver: zodResolver(referralDeclineSchema),
    defaultValues: { reason: "" },
  });

  useEffect(() => {
    if (open) reset({ reason: "" });
  }, [open, reset]);

  const subject = patientName
    ? `the referral for ${patientName}`
    : "this referral";

  const onSubmit = handleSubmit(async ({ reason }) => {
    try {
      await onConfirm(reason);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to decline the referral";
      if (/reason/i.test(message)) {
        setError("reason", { type: "server", message });
      } else {
        toast.error(message);
      }
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !isSubmitting) onClose();
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Decline {subject}?</DialogTitle>
            <DialogDescription>
              The referral is marked as declined, and the referring doctor is
              told the reason.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="referral-decline-reason">
              Reason for declining
              <span aria-hidden="true" className="ml-0.5 text-red-500">
                *
              </span>
              <span className="sr-only"> (required)</span>
            </Label>
            <Textarea
              id="referral-decline-reason"
              rows={4}
              maxLength={REFERRAL_DECLINE_REASON_MAX}
              placeholder="e.g. Doctor unavailable this month; patient advised to see the ophthalmologist directly."
              aria-invalid={Boolean(errors.reason)}
              {...register("reason")}
            />
            {errors.reason?.message ? (
              <p className="text-xs text-red-500">{errors.reason.message}</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={onClose}
            >
              Go back
            </Button>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Decline
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
