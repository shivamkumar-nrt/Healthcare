"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  bloodBankTransfusionsService,
  type BloodBankTransfusion,
} from "@/services/blood-bank-transfusions.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import {
  transfusionStopSchema,
  type TransfusionStopValues,
} from "./transfusion.validation";

interface DialogProps {
  transfusion: BloodBankTransfusion;
  onClose: () => void;
  onDone: (updated: BloodBankTransfusion) => void;
}

/** Completing ends the transfusion and marks the issue TRANSFUSED, so it is confirmed first. */
export function BloodBankTransfusionCompleteDialog({
  transfusion,
  onClose,
  onDone,
}: DialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const updated = await bloodBankTransfusionsService.complete(transfusion.id);
      toast.success(`Transfusion ${transfusion.transfusionNumber} completed`);
      onDone(updated);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to complete transfusion");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AlertDialog open onOpenChange={(next) => !next && !submitting && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Complete {transfusion.transfusionNumber}?</AlertDialogTitle>
          <AlertDialogDescription>
            The transfusion is closed and the unit is recorded as transfused. No further
            observations can be added.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <BloodBankErrorBanner message={error} /> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
          <Button onClick={() => void confirm()} disabled={submitting}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Complete transfusion
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function BloodBankTransfusionStopDialog({
  transfusion,
  onClose,
  onDone,
}: DialogProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<TransfusionStopValues>({
    resolver: zodResolver(transfusionStopSchema),
    defaultValues: { reason: "" },
  });

  const submit = handleSubmit(
    async (values) => {
      setServerError(null);
      try {
        const updated = await bloodBankTransfusionsService.stop(transfusion.id, values.reason);
        toast.success(`Transfusion ${transfusion.transfusionNumber} stopped`);
        onDone(updated);
      } catch (caught) {
        setServerError(caught instanceof Error ? caught.message : "Failed to stop transfusion");
      }
    },
    () => setFocus("reason"),
  );

  return (
    <AlertDialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Stop {transfusion.transfusionNumber}?</AlertDialogTitle>
          <AlertDialogDescription>
            The transfusion is closed as stopped. The reason is kept on the record.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form onSubmit={submit} className="space-y-3" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="stop-reason" className="text-xs">
              Reason <RequiredMark />
            </Label>
            <Textarea
              id="stop-reason"
              rows={3}
              maxLength={1000}
              aria-invalid={Boolean(errors.reason)}
              {...register("reason")}
            />
            {errors.reason ? <p className="text-xs text-red-600">{errors.reason.message}</p> : null}
          </div>
          {serverError ? <BloodBankErrorBanner message={serverError} /> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Stop transfusion
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
