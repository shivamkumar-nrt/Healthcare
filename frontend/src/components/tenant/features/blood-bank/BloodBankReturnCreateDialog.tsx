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
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  bloodBankReturnsService,
  type BloodBankReturn,
} from "@/services/blood-bank-returns.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { BloodBankIssuePicker } from "./BloodBankIssuePicker";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { toReturnPayload } from "./return.helpers";
import { returnCreateSchema, type ReturnCreateValues } from "./return.validation";

interface Props {
  initialIssueId?: string | null;
  onClose: () => void;
  onDone: (created: BloodBankReturn) => void;
}

export function BloodBankReturnCreateDialog({ initialIssueId, onClose, onDone }: Props) {
  const [rootError, setRootError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ReturnCreateValues>({
    resolver: zodResolver(returnCreateSchema),
    defaultValues: { issueId: initialIssueId ?? "", reason: "", condition: "", remarks: "" },
  });

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const created = await bloodBankReturnsService.create(toReturnPayload(values));
        toast.success(`Return ${created.returnNumber} recorded`);
        onDone(created);
      } catch (error) {
        setRootError(error instanceof Error ? error.message : "Failed to record return");
      }
    },
    (invalid) => setFocus((Object.keys(invalid)[0] ?? "issueId") as keyof ReturnCreateValues),
  );

  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Record return</DialogTitle>
            <DialogDescription>
              The unit goes to pending evaluation. Returned units are never put back in
              stock automatically.
            </DialogDescription>
          </DialogHeader>
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}

          <div className="space-y-1.5">
            <Label htmlFor="return-issue" className="text-xs">
              Issued unit <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="issueId"
              render={({ field }) => (
                <BloodBankIssuePicker
                  id="return-issue"
                  returnableOnly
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
            <Label htmlFor="return-reason" className="text-xs">
              Reason <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="reason"
              render={({ field }) => (
                <BloodBankMasterSelect
                  id="return-reason"
                  type="RETURN_REASON"
                  value={field.value}
                  onChange={(code) => field.onChange(code)}
                  disabled={isSubmitting}
                  placeholder="Select a reason"
                />
              )}
            />
            {errors.reason ? (
              <p className="text-xs text-red-600">{errors.reason.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="return-condition" className="text-xs">
              Condition on return
            </Label>
            <Textarea
              id="return-condition"
              rows={2}
              maxLength={2000}
              placeholder="Seal, temperature, bag integrity..."
              aria-invalid={Boolean(errors.condition)}
              {...register("condition")}
            />
            {errors.condition ? (
              <p className="text-xs text-red-600">{errors.condition.message}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="return-remarks" className="text-xs">
              Remarks
            </Label>
            <Textarea
              id="return-remarks"
              rows={2}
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
              Record return
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
