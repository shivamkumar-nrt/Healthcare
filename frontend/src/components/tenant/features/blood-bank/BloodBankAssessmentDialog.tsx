"use client";

import { useEffect, useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankScreeningsService,
  type BloodBankScreening,
} from "@/services/blood-bank-screenings.service";
import { bloodBankEligibilityService } from "@/services/blood-bank-eligibility.service";
import { BloodBankErrorBanner, BloodBankStatusBadge, RequiredMark } from "./blood-bank-ui";
import { useBloodBankTestTypeLabel } from "./use-test-type-label";
import {
  formatDateTime,
  humanizeStatus,
  mapServerErrorToField,
  todayLocalDate,
} from "./blood-bank.helpers";
import {
  ASSESSMENT_STATUSES,
  assessmentFormSchema,
  emptyAssessmentFormValues,
  isDeferral,
  toAssessmentPayload,
  type AssessmentFormValues,
} from "./eligibility.validation";
import { eligibleOutcomeGate } from "./eligibility.helpers";
import { useEligibilityCheck } from "./use-eligibility-check";
import { BloodBankDonorPicker } from "./BloodBankDonorPicker";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";
import { BloodBankEligibilityPanel } from "./BloodBankEligibilityPanel";

const LABEL = "text-xs font-medium text-gray-900 dark:text-white mb-2 block";
const ASSESSMENT_FIELDS = [
  "donorId",
  "bloodBankId",
  "donationType",
  "status",
  "reason",
  "deferredUntil",
  "screeningIds",
  "notes",
] as const;

function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="mt-1 text-xs text-red-500">
      {message}
    </p>
  ) : null;
}

export function BloodBankAssessmentDialog({
  open,
  onOpenChange,
  presetDonorId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presetDonorId?: string;
  onSaved: () => void;
}) {
  const testLabel = useBloodBankTestTypeLabel();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<AssessmentFormValues>({
    resolver: zodResolver(assessmentFormSchema),
    defaultValues: emptyAssessmentFormValues,
  });

  const [donorId, bloodBankId, donationType, status, screeningIds] = useWatch({
    control,
    name: ["donorId", "bloodBankId", "donationType", "status", "screeningIds"],
  });

  const [loadedScreenings, setLoadedScreenings] = useState<{
    donorId: string;
    rows: BloodBankScreening[];
  } | null>(null);
  const screeningsReady = loadedScreenings?.donorId === donorId;
  const screenings = screeningsReady ? loadedScreenings.rows : [];
  const screeningsLoading = Boolean(open && donorId) && !screeningsReady;

  useEffect(() => {
    if (open) {
      reset({ ...emptyAssessmentFormValues, donorId: presetDonorId ?? "" });
    }
  }, [open, presetDonorId, reset]);

  useEffect(() => {
    setValue("screeningIds", []);
    if (!open || !donorId) return;
    let cancelled = false;
    bloodBankScreeningsService
      .listLiveForDonor(donorId)
      .then((response) => {
        if (!cancelled) setLoadedScreenings({ donorId, rows: response.data });
      })
      .catch(() => {
        if (!cancelled) setLoadedScreenings({ donorId, rows: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [open, donorId, setValue]);

  const preview = useEligibilityCheck(
    open ? donorId : "",
    bloodBankId,
    donationType,
  );
  const gate = useMemo(() => eligibleOutcomeGate(preview.check), [preview.check]);

  useEffect(() => {
    if (!gate.allowed && status === "ELIGIBLE") {
      setValue("status", "PENDING_REVIEW");
    }
  }, [gate.allowed, status, setValue]);

  const onSubmit = async (values: AssessmentFormValues) => {
    try {
      await bloodBankEligibilityService.create(toAssessmentPayload(values));
      toast.success("Eligibility assessment recorded");
      onOpenChange(false);
      onSaved();
    } catch (error) {
      const { field, message } = mapServerErrorToField(
        error,
        ASSESSMENT_FIELDS,
        "Failed to record assessment",
      );
      setError(field, { type: "server", message });
      toast.error(message);
    }
  };

  const toggleScreening = (id: string, checked: boolean) => {
    setValue(
      "screeningIds",
      checked ? [...screeningIds, id] : screeningIds.filter((item) => item !== id),
      { shouldDirty: true },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>New eligibility assessment</DialogTitle>
          <DialogDescription>
            The outcome is checked against the donation interval and the donor&apos;s
            screenings. The server has the final say.
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {errors.root?.message ? (
            <BloodBankErrorBanner message={errors.root.message} />
          ) : null}

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <Label className={LABEL}>
                Donor <RequiredMark />
              </Label>
              <Controller
                control={control}
                name="donorId"
                render={({ field }) => (
                  <BloodBankDonorPicker
                    value={field.value}
                    onChange={(id) => field.onChange(id)}
                    disabled={Boolean(presetDonorId) || isSubmitting}
                  />
                )}
              />
              <FieldError message={errors.donorId?.message} />
            </div>
            <div>
              <Label className={LABEL}>
                Blood bank <RequiredMark />
              </Label>
              <Controller
                control={control}
                name="bloodBankId"
                render={({ field }) => (
                  <BloodBankBankSelect
                    value={field.value}
                    onChange={(id) => field.onChange(id)}
                    disabled={isSubmitting}
                  />
                )}
              />
              <FieldError message={errors.bloodBankId?.message} />
            </div>
            <div>
              <Label className={LABEL}>Donation type</Label>
              <Controller
                control={control}
                name="donationType"
                render={({ field }) => (
                  <BloodBankMasterSelect
                    type="DONATION_TYPE"
                    value={field.value}
                    onChange={(code) => field.onChange(code)}
                    disabled={isSubmitting}
                    allowNone
                    placeholder="Default rule"
                  />
                )}
              />
            </div>
          </div>

          {donorId && bloodBankId ? (
            <div aria-live="polite">
              {preview.loading && !preview.check ? (
                <div className="flex items-center gap-2 text-xs text-gray-500">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking donor
                  eligibility...
                </div>
              ) : null}
              {preview.error ? <BloodBankErrorBanner message={preview.error} /> : null}
              {preview.check ? (
                <BloodBankEligibilityPanel check={preview.check} compact />
              ) : null}
            </div>
          ) : null}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <Label className={LABEL}>
                Outcome <RequiredMark />
              </Label>
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger ref={field.ref} className="w-full">
                      <SelectValue placeholder="Select outcome" />
                    </SelectTrigger>
                    <SelectContent>
                      {ASSESSMENT_STATUSES.map((value) => (
                        <SelectItem
                          key={value}
                          value={value}
                          disabled={value === "ELIGIBLE" && !gate.allowed}
                        >
                          {humanizeStatus(value)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {!gate.allowed ? (
                <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                  &quot;Eligible&quot; is unavailable: {gate.reason}
                </p>
              ) : null}
              <FieldError message={errors.status?.message} />
            </div>
            {status === "TEMPORARILY_DEFERRED" ? (
              <div>
                <Label htmlFor="assessment-until" className={LABEL}>
                  Deferred until <RequiredMark />
                </Label>
                <Input
                  id="assessment-until"
                  type="date"
                  min={todayLocalDate()}
                  {...register("deferredUntil")}
                />
                <FieldError message={errors.deferredUntil?.message} />
              </div>
            ) : null}
          </div>

          <div>
            <Label htmlFor="assessment-reason" className={LABEL}>
              Reason {isDeferral(status) ? <RequiredMark /> : null}
            </Label>
            <Textarea
              id="assessment-reason"
              rows={2}
              maxLength={2000}
              {...register("reason")}
            />
            <FieldError message={errors.reason?.message} />
          </div>

          <div>
            <Label className={LABEL}>Based on screenings</Label>
            {!donorId ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Choose a donor to see their screenings. Leave empty to use the latest
                of each test type.
              </p>
            ) : screeningsLoading ? (
              <p className="text-xs text-gray-500">Loading screenings...</p>
            ) : screenings.length === 0 ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                No screenings recorded for this donor.
              </p>
            ) : (
              <ul className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-gray-200 p-2 dark:border-zinc-800">
                {screenings.map((screening) => (
                  <li key={screening.id}>
                    <label className="flex cursor-pointer items-center gap-2 text-xs">
                      <Checkbox
                        checked={screeningIds.includes(screening.id)}
                        onCheckedChange={(checked) =>
                          toggleScreening(screening.id, checked === true)
                        }
                      />
                      <span className="flex-1 truncate">
                        {screening.screeningNumber} · {testLabel(screening.testType)} ·{" "}
                        {formatDateTime(screening.screenedAt)}
                      </span>
                      <BloodBankStatusBadge status={screening.resultStatus} />
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <FieldError message={errors.screeningIds?.message} />
          </div>

          <div>
            <Label htmlFor="assessment-notes" className={LABEL}>
              Notes
            </Label>
            <Textarea
              id="assessment-notes"
              rows={2}
              maxLength={2000}
              {...register("notes")}
            />
            <FieldError message={errors.notes?.message} />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
            >
              {isSubmitting ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
              Record assessment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
