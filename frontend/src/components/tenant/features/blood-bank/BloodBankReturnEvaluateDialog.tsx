"use client";

import { useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  bloodBankReturnsService,
  type BloodBankReturn,
} from "@/services/blood-bank-returns.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { OUTCOME_HINTS, OUTCOME_LABELS, toEvaluatePayload } from "./return.helpers";
import {
  RETURN_OUTCOMES,
  returnEvaluateSchema,
  type ReturnEvaluateValues,
} from "./return.validation";

interface Props {
  returned: BloodBankReturn;
  onClose: () => void;
  onDone: (updated: BloodBankReturn) => void;
}

export function BloodBankReturnEvaluateDialog({ returned, onClose, onDone }: Props) {
  const [rootError, setRootError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ReturnEvaluateValues>({
    resolver: zodResolver(returnEvaluateSchema),
    defaultValues: {
      outcome: "QUARANTINE",
      evaluation: "",
      disposalReasonCode: "",
      disposalCategory: "",
    },
  });
  const outcome = useWatch({ control, name: "outcome" });

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const updated = await bloodBankReturnsService.evaluate(
          returned.id,
          toEvaluatePayload(values),
        );
        toast.success(`Return ${returned.returnNumber} evaluated`);
        onDone(updated);
      } catch (error) {
        // The refusal for AVAILABLE (expired or reactive unit) is worded for users; show it as is.
        setRootError(error instanceof Error ? error.message : "Failed to evaluate return");
      }
    },
    (invalid) => setFocus((Object.keys(invalid)[0] ?? "evaluation") as keyof ReturnEvaluateValues),
  );

  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Evaluate {returned.returnNumber}</DialogTitle>
            <DialogDescription>
              Returned units are never put back in stock automatically. Record what the
              evaluation found and where the component goes next.
            </DialogDescription>
          </DialogHeader>
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}

          <div className="space-y-1.5">
            <Label htmlFor="evaluate-outcome" className="text-xs">
              Outcome <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="outcome"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange} disabled={isSubmitting}>
                  <SelectTrigger id="evaluate-outcome" className="h-9 text-sm w-full">
                    <SelectValue placeholder="Select an outcome" />
                  </SelectTrigger>
                  <SelectContent>
                    {RETURN_OUTCOMES.map((value) => (
                      <SelectItem key={value} value={value}>
                        {OUTCOME_LABELS[value]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {OUTCOME_HINTS[outcome]}
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="evaluate-note" className="text-xs">
              Evaluation note <RequiredMark />
            </Label>
            <Textarea
              id="evaluate-note"
              rows={3}
              maxLength={4000}
              aria-invalid={Boolean(errors.evaluation)}
              {...register("evaluation")}
            />
            {errors.evaluation ? (
              <p className="text-xs text-red-600">{errors.evaluation.message}</p>
            ) : null}
          </div>

          {outcome === "DISPOSAL_PENDING" ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="evaluate-disposal-reason" className="text-xs">
                  Disposal reason <RequiredMark />
                </Label>
                <Controller
                  control={control}
                  name="disposalReasonCode"
                  render={({ field }) => (
                    <BloodBankMasterSelect
                      id="evaluate-disposal-reason"
                      type="DISPOSAL_REASON"
                      value={field.value}
                      onChange={(code) => field.onChange(code)}
                      disabled={isSubmitting}
                      placeholder="Select a disposal reason"
                    />
                  )}
                />
                {errors.disposalReasonCode ? (
                  <p className="text-xs text-red-600">{errors.disposalReasonCode.message}</p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="evaluate-disposal-category" className="text-xs">
                  Disposal category
                </Label>
                <Input
                  id="evaluate-disposal-category"
                  maxLength={60}
                  className="h-9 text-sm"
                  aria-invalid={Boolean(errors.disposalCategory)}
                  {...register("disposalCategory")}
                />
                {errors.disposalCategory ? (
                  <p className="text-xs text-red-600">{errors.disposalCategory.message}</p>
                ) : null}
              </div>
            </>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Save evaluation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
