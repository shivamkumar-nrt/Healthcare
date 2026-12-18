"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  bloodBankTransfusionsService,
  type BloodBankTransfusion,
} from "@/services/blood-bank-transfusions.service";
import { BloodBankErrorBanner } from "./blood-bank-ui";
import { toObservationPayload, VITAL_FIELDS } from "./transfusion.helpers";
import {
  observationSchema,
  type ObservationFormValues,
} from "./transfusion.validation";

const EMPTY: ObservationFormValues = {
  temperature: "",
  pulse: "",
  bloodPressure: "",
  respiratoryRate: "",
  spo2: "",
  note: "",
  recordedAt: "",
};

/** Records one monitoring reading. Values are stored as entered; nothing is interpreted or flagged here. */
export function BloodBankTransfusionObservationForm({
  transfusionId,
  onSaved,
}: {
  transfusionId: string;
  onSaved: (updated: BloodBankTransfusion) => void;
}) {
  const [rootError, setRootError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ObservationFormValues>({
    resolver: zodResolver(observationSchema),
    defaultValues: EMPTY,
  });

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const updated = await bloodBankTransfusionsService.addMonitoring(
          transfusionId,
          toObservationPayload(values),
        );
        toast.success("Observation recorded");
        reset(EMPTY);
        onSaved(updated);
      } catch (error) {
        setRootError(error instanceof Error ? error.message : "Failed to record observation");
      }
    },
    (invalid) => setFocus((Object.keys(invalid)[0] ?? "note") as keyof ObservationFormValues),
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-3">
      {rootError ? <BloodBankErrorBanner message={rootError} /> : null}
      <div className="grid grid-cols-2 gap-3">
        {VITAL_FIELDS.map((field) => (
          <div key={field.key} className="space-y-1">
            <Label htmlFor={`obs-${field.key}`} className="text-xs">
              {field.label} ({field.unit})
            </Label>
            <Input
              id={`obs-${field.key}`}
              inputMode={field.numeric ? "decimal" : "text"}
              className="h-9 text-sm"
              aria-invalid={Boolean(errors[field.key])}
              {...register(field.key)}
            />
            {errors[field.key] ? (
              <p className="text-xs text-red-600">{errors[field.key]?.message}</p>
            ) : null}
          </div>
        ))}
        <div className="space-y-1">
          <Label htmlFor="obs-recordedAt" className="text-xs">
            Recorded at
          </Label>
          <Input
            id="obs-recordedAt"
            type="datetime-local"
            className="h-9 text-sm"
            aria-invalid={Boolean(errors.recordedAt)}
            {...register("recordedAt")}
          />
          {errors.recordedAt ? (
            <p className="text-xs text-red-600">{errors.recordedAt.message}</p>
          ) : (
            <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">Blank means now.</p>
          )}
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="obs-note" className="text-xs">
          Note
        </Label>
        <Textarea
          id="obs-note"
          rows={2}
          maxLength={1000}
          aria-invalid={Boolean(errors.note)}
          {...register("note")}
        />
        {errors.note ? <p className="text-xs text-red-600">{errors.note.message}</p> : null}
      </div>
      <Button type="submit" size="sm" disabled={isSubmitting} className="gap-1.5">
        {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        Add observation
      </Button>
    </form>
  );
}
