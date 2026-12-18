"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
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
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { abortReasonSchema, type AbortReasonValues } from "./collection.validation";

interface ReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  /** Throw to keep the dialog open; the message is shown verbatim. */
  onConfirm: (reason: string) => Promise<void>;
}

/** AlertDialog that requires a 3-1000 character reason (abort, cancel, reject). */
export function BloodBankCollectionReasonDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: ReasonDialogProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<AbortReasonValues>({
    resolver: zodResolver(abortReasonSchema),
    defaultValues: { reason: "" },
  });

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      reset({ reason: "" });
      setServerError(null);
    }
    onOpenChange(next);
  };

  const submit = handleSubmit(
    async (values) => {
      setServerError(null);
      try {
        await onConfirm(values.reason);
        handleOpenChange(false);
      } catch (error) {
        setServerError(error instanceof Error ? error.message : "Request failed");
      }
    },
    () => setFocus("reason"),
  );

  return (
    <AlertDialog open={open} onOpenChange={(next) => !isSubmitting && handleOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <form onSubmit={submit} className="space-y-3" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="bb-reason" className="text-xs">
              Reason <RequiredMark />
            </Label>
            <Textarea
              id="bb-reason"
              rows={3}
              maxLength={1000}
              aria-invalid={Boolean(errors.reason)}
              {...register("reason")}
            />
            {errors.reason ? (
              <p className="text-xs text-red-600">{errors.reason.message}</p>
            ) : null}
          </div>
          {serverError ? <BloodBankErrorBanner message={serverError} /> : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSubmitting}>Cancel</AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={isSubmitting} className="gap-1.5">
              {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {confirmLabel}
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
