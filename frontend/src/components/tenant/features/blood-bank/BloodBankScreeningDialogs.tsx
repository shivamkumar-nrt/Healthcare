"use client";

import { useEffect } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Upload, X } from "lucide-react";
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
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { useBloodBankTestTypeLabel } from "./use-test-type-label";
import { humanizeStatus, mapServerErrorToField } from "./blood-bank.helpers";
import {
  RECORDABLE_SCREENING_RESULTS,
  emptyScreeningFormValues,
  screeningCancelSchema,
  screeningFormSchema,
  screeningResultSchema,
  toIsoInstant,
  type ScreeningCancelValues,
  type ScreeningFormValues,
  type ScreeningResultValues,
} from "./screening.validation";
import { BloodBankDonorPicker } from "./BloodBankDonorPicker";
import { BloodBankBankSelect } from "./BloodBankBankSelect";
import { BloodBankMasterSelect } from "./BloodBankMasterSelect";

const LABEL = "text-xs font-medium text-gray-900 dark:text-white mb-2 block";

function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="mt-1 text-xs text-red-500">
      {message}
    </p>
  ) : null;
}

function SubmitLabel({ busy, label }: { busy: boolean; label: string }) {
  return (
    <>
      {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
      {label}
    </>
  );
}

const SCREENING_FIELDS = ["donorId", "bloodBankId", "testType", "sampleId", "screenedAt", "remarks"] as const;

export function RecordScreeningDialog({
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
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ScreeningFormValues>({
    resolver: zodResolver(screeningFormSchema),
    defaultValues: emptyScreeningFormValues,
  });

  useEffect(() => {
    if (open) {
      reset({ ...emptyScreeningFormValues, donorId: presetDonorId ?? "" });
    }
  }, [open, presetDonorId, reset]);

  const onSubmit = async (values: ScreeningFormValues) => {
    try {
      const created = await bloodBankScreeningsService.create({
        donorId: values.donorId,
        bloodBankId: values.bloodBankId,
        testType: values.testType,
        ...(values.sampleId.trim() ? { sampleId: values.sampleId.trim() } : {}),
        ...(toIsoInstant(values.screenedAt)
          ? { screenedAt: toIsoInstant(values.screenedAt) }
          : {}),
        ...(values.remarks.trim() ? { remarks: values.remarks.trim() } : {}),
      });
      toast.success(`Screening ${created.screeningNumber} recorded`);
      onOpenChange(false);
      onSaved();
    } catch (error) {
      const { field, message } = mapServerErrorToField(
        error,
        SCREENING_FIELDS,
        "Failed to record screening",
      );
      setError(field, { type: "server", message });
      toast.error(message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !isSubmitting && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Record screening</DialogTitle>
          <DialogDescription>
            Create a pre-donation screening. The result is entered afterwards.
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {errors.root?.message ? (
            <BloodBankErrorBanner message={errors.root.message} />
          ) : null}
          <div>
            <Label className={LABEL}>
              Donor <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="donorId"
              render={({ field }) => (
                <BloodBankDonorPicker
                  value={field.value}
                  onChange={(donorId) => field.onChange(donorId)}
                  disabled={Boolean(presetDonorId) || isSubmitting}
                />
              )}
            />
            <FieldError message={errors.donorId?.message} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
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
                    onChange={(bankId) => field.onChange(bankId)}
                    disabled={isSubmitting}
                  />
                )}
              />
              <FieldError message={errors.bloodBankId?.message} />
            </div>
            <div>
              <Label className={LABEL}>
                Test type <RequiredMark />
              </Label>
              <Controller
                control={control}
                name="testType"
                render={({ field }) => (
                  <BloodBankMasterSelect
                    type="TEST_TYPE"
                    value={field.value}
                    onChange={(code) => field.onChange(code)}
                    disabled={isSubmitting}
                    placeholder="Select test type"
                  />
                )}
              />
              <FieldError message={errors.testType?.message} />
            </div>
            <div>
              <Label htmlFor="screening-sample" className={LABEL}>
                Sample ID
              </Label>
              <Input id="screening-sample" maxLength={80} {...register("sampleId")} />
              <FieldError message={errors.sampleId?.message} />
            </div>
            <div>
              <Label htmlFor="screening-at" className={LABEL}>
                Screened at
              </Label>
              <Input
                id="screening-at"
                type="datetime-local"
                {...register("screenedAt")}
              />
              <FieldError message={errors.screenedAt?.message} />
            </div>
          </div>
          <div>
            <Label htmlFor="screening-remarks" className={LABEL}>
              Remarks
            </Label>
            <Textarea
              id="screening-remarks"
              rows={2}
              maxLength={2000}
              {...register("remarks")}
            />
            <FieldError message={errors.remarks?.message} />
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
              <SubmitLabel busy={isSubmitting} label="Record screening" />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecordScreeningResultDialog({
  screening,
  onClose,
  onSaved,
}: {
  screening: BloodBankScreening | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const testLabel = useBloodBankTestTypeLabel();
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ScreeningResultValues>({
    resolver: zodResolver(screeningResultSchema),
    defaultValues: { resultStatus: "ACCEPTABLE", result: "", reportFile: null },
  });

  useEffect(() => {
    if (screening) {
      const current = RECORDABLE_SCREENING_RESULTS.find(
        (status) => status === screening.resultStatus,
      );
      reset({
        resultStatus: current ?? "ACCEPTABLE",
        result: screening.result ?? "",
        reportFile: null,
      });
    }
  }, [screening, reset]);

  const onSubmit = async (values: ScreeningResultValues) => {
    if (!screening) return;
    try {
      await bloodBankScreeningsService.recordResult(screening.id, {
        resultStatus: values.resultStatus,
        ...(values.result ? { result: values.result } : {}),
      });
    } catch (error) {
      const { message } = mapServerErrorToField(error, ["result"], "Failed to record result");
      setError("root", { type: "server", message });
      toast.error(message);
      return;
    }

    if (values.reportFile) {
      try {
        await bloodBankScreeningsService.uploadReport(screening.id, values.reportFile);
      } catch (error) {
        // The result is already saved; keep the dialog open so the file can be retried.
        const { message } = mapServerErrorToField(error, ["reportFile"], "Failed to upload report");
        setError("root", {
          type: "server",
          message: `Result saved, but the report was not uploaded: ${message}`,
        });
        toast.error(message);
        onSaved();
        return;
      }
    }
    toast.success(`Result recorded for ${screening.screeningNumber}`);
    onClose();
    onSaved();
  };

  return (
    <Dialog
      open={screening !== null}
      onOpenChange={(next) => !next && !isSubmitting && onClose()}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Record result</DialogTitle>
          <DialogDescription>
            {screening
              ? `${screening.screeningNumber} · ${screening.donorNumber} · ${testLabel(screening.testType)}`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {errors.root?.message ? (
            <BloodBankErrorBanner message={errors.root.message} />
          ) : null}
          <div>
            <Label className={LABEL}>
              Result <RequiredMark />
            </Label>
            <Controller
              control={control}
              name="resultStatus"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger ref={field.ref} className="w-full">
                    <SelectValue placeholder="Select result" />
                  </SelectTrigger>
                  <SelectContent>
                    {RECORDABLE_SCREENING_RESULTS.map((status) => (
                      <SelectItem key={status} value={status}>
                        {humanizeStatus(status)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            <FieldError message={errors.resultStatus?.message} />
          </div>
          <div>
            <Label htmlFor="screening-result" className={LABEL}>
              Result details
            </Label>
            <Textarea
              id="screening-result"
              rows={3}
              maxLength={2000}
              {...register("result")}
            />
            <FieldError message={errors.result?.message} />
          </div>
          <div>
            <Label className={LABEL}>Lab report (optional)</Label>
            {screening?.reportFileUrl ? (
              <a
                href={screening.reportFileUrl}
                target="_blank"
                rel="noreferrer"
                className="mb-2 block truncate rounded-md border border-gray-200 px-3 py-2 text-xs text-[var(--brand-primary)] hover:bg-gray-50 dark:border-zinc-800"
              >
                {screening.reportFileName || "View uploaded report"}
              </a>
            ) : null}
            <Controller
              control={control}
              name="reportFile"
              render={({ field }) =>
                field.value ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-gray-200 px-3 py-2 text-xs dark:border-zinc-800">
                    <span className="truncate text-gray-700 dark:text-zinc-300">
                      {field.value.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => field.onChange(null)}
                      className="shrink-0 text-gray-400 hover:text-red-500"
                      aria-label="Remove selected report file"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : (
                  <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-gray-300 px-3 py-4 text-xs text-gray-500 hover:bg-gray-50 dark:border-zinc-700 dark:text-zinc-400">
                    <Upload className="h-3.5 w-3.5" />
                    <span>
                      {screening?.reportFileUrl ? "Replace report file" : "Upload report (PDF or image)"}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,image/png,image/jpeg"
                      className="hidden"
                      onChange={(event) => {
                        field.onChange(event.target.files?.[0] ?? null);
                        event.target.value = "";
                      }}
                    />
                  </label>
                )
              }
            />
            <p className="mt-1 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              PDF, PNG, or JPEG, up to 10MB. Uploaded when you save the result.
            </p>
            <FieldError message={errors.reportFile?.message} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
            >
              <SubmitLabel busy={isSubmitting} label="Save result" />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CancelScreeningDialog({
  screening,
  onClose,
  onSaved,
}: {
  screening: BloodBankScreening | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ScreeningCancelValues>({
    resolver: zodResolver(screeningCancelSchema),
    defaultValues: { reason: "" },
  });

  useEffect(() => {
    if (screening) reset({ reason: "" });
  }, [screening, reset]);

  const onSubmit = async (values: ScreeningCancelValues) => {
    if (!screening) return;
    try {
      await bloodBankScreeningsService.cancel(screening.id, values.reason);
      toast.success(`Screening ${screening.screeningNumber} cancelled`);
      onClose();
      onSaved();
    } catch (error) {
      const { message } = mapServerErrorToField(error, ["reason"], "Failed to cancel screening");
      setError("root", { type: "server", message });
      toast.error(message);
    }
  };

  return (
    <Dialog
      open={screening !== null}
      onOpenChange={(next) => !next && !isSubmitting && onClose()}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel screening?</DialogTitle>
          <DialogDescription>
            {screening
              ? `${screening.screeningNumber} will become read-only. This cannot be undone.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {errors.root?.message ? (
            <BloodBankErrorBanner message={errors.root.message} />
          ) : null}
          <div>
            <Label htmlFor="screening-cancel-reason" className={LABEL}>
              Reason <RequiredMark />
            </Label>
            <Textarea
              id="screening-cancel-reason"
              rows={3}
              maxLength={2000}
              {...register("reason")}
            />
            <FieldError message={errors.reason?.message} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>
              Keep screening
            </Button>
            <Button type="submit" disabled={isSubmitting} className="bg-red-600 hover:bg-red-700 text-white">
              <SubmitLabel busy={isSubmitting} label="Cancel screening" />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
