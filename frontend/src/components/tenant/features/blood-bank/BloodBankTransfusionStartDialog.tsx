"use client";

import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  bloodBankTransfusionsService,
  type BloodBankTransfusion,
} from "@/services/blood-bank-transfusions.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { BloodBankIssuePicker } from "./BloodBankIssuePicker";
import { localDateTimeToIso, nowLocalDateTime } from "./transfusion.helpers";
import {
  transfusionStartSchema,
  type TransfusionStartValues,
} from "./transfusion.validation";

interface Props {
  initialIssueId?: string | null;
  onClose: () => void;
  onDone: (transfusion: BloodBankTransfusion) => void;
}

export function BloodBankTransfusionStartDialog({
  initialIssueId,
  onClose,
  onDone,
}: Props) {
  const [rootError, setRootError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<TransfusionStartValues>({
    resolver: zodResolver(transfusionStartSchema),
    defaultValues: {
      issueId: initialIssueId ?? "",
      startedAt: nowLocalDateTime(),
      remarks: "",
    },
  });

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const transfusion = await bloodBankTransfusionsService.start({
          issueId: values.issueId,
          startedAt: localDateTimeToIso(values.startedAt),
          ...(values.remarks.trim() ? { remarks: values.remarks.trim() } : {}),
        });
        toast.success(`Transfusion ${transfusion.transfusionNumber} started`);
        onDone(transfusion);
      } catch (error) {
        // A 409 here usually means a transfusion already exists for this issue; keep the form open.
        setRootError(error instanceof Error ? error.message : "Failed to start transfusion");
      }
    },
    (invalid) => setFocus((Object.keys(invalid)[0] ?? "issueId") as keyof TransfusionStartValues),
  );

  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Start transfusion</DialogTitle>
            <DialogDescription>
              Record the start of a transfusion for an issued unit. Only one transfusion
              can be recorded per issue.
            </DialogDescription>
          </DialogHeader>
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}

          <div className="space-y-1.5">
            <Label htmlFor="transfusion-issue" className="text-xs">
              Issued unit <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="issueId"
              render={({ field }) => (
                <BloodBankIssuePicker
                  id="transfusion-issue"
                  value={field.value}
                  onChange={(id) => field.onChange(id)}
                  disabled={isSubmitting}
                  invalid={Boolean(errors.issueId)}
                />
              )}
            />
            {errors.issueId ? (
              <p className="text-xs text-red-600">{errors.issueId.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="transfusion-started" className="text-xs">
              Started at
            </Label>
            <Input
              id="transfusion-started"
              type="datetime-local"
              className="h-9 text-sm"
              aria-invalid={Boolean(errors.startedAt)}
              {...register("startedAt")}
            />
            {errors.startedAt ? (
              <p className="text-xs text-red-600">{errors.startedAt.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="transfusion-remarks" className="text-xs">
              Remarks
            </Label>
            <Textarea
              id="transfusion-remarks"
              rows={3}
              maxLength={2000}
              aria-invalid={Boolean(errors.remarks)}
              {...register("remarks")}
            />
            {errors.remarks ? (
              <p className="text-xs text-red-600">{errors.remarks.message}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Start transfusion
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
