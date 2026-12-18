"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { FlaskConical, Loader2, Upload } from "lucide-react";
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
import { PatientDocumentsField } from "@/components/tenant/features/patients/components/PatientDocumentsField";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import { uploadPatientPortalLabReport } from "@/services/patient-portal.service";
import { getTodayIsoDate } from "@/lib/iso-date";

const schema = z.object({
  tenantId: z.string().min(1, "Choose your clinic"),
  externalLabName: z
    .string()
    .trim()
    .max(160, "Keep the lab name under 160 characters")
    .optional(),
  reportDate: z
    .string()
    .optional()
    .refine((value) => !value || value <= getTodayIsoDate(), {
      message: "The report date cannot be in the future",
    }),
});

type Values = z.infer<typeof schema>;

/**
 * "Had a test done at another lab?" — the patient uploads that lab's report.
 * It goes on their record at the clinic; AI reads it, the doctor sees it and
 * the lab checks and verifies the values into the order the doctor wrote.
 */
export function PortalExternalLabReportUpload() {
  const { portalData, refresh } = usePatientPortalData();
  const clinics = portalData.clinics;
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      tenantId: clinics.length === 1 ? clinics[0].id : "",
      externalLabName: "",
      reportDate: "",
    },
  });

  if (clinics.length === 0) {
    return null;
  }

  const close = () => {
    if (isSubmitting) return;
    setFiles([]);
    setFileError(null);
    reset({
      tenantId: clinics.length === 1 ? clinics[0].id : "",
      externalLabName: "",
      reportDate: "",
    });
    setOpen(false);
  };

  const onSubmit = async (values: Values) => {
    if (files.length === 0) {
      setFileError("Choose the report to upload");
      return;
    }
    try {
      await uploadPatientPortalLabReport({
        tenantId: values.tenantId,
        externalLabName: values.externalLabName,
        reportDate: values.reportDate,
        file: files[0],
      });
      toast.success(
        "Report uploaded. Your clinic will check it and add it to your record.",
      );
      void refresh();
      close();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    }
  };

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-dashed border-gray-300 bg-white px-[18px] py-3.5 dark:border-zinc-700 dark:bg-zinc-900">
        <div className="flex min-w-0 items-start gap-2.5">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
          <div className="min-w-0">
            <p className="text-[0.8125rem] text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              Had a test done at another lab?
            </p>
            <p className="text-[0.75rem] text-gray-500 dark:text-zinc-400">
              Upload its report — your doctor sees it, and the clinic adds the
              results to your record.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          className="rounded-full bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
          onClick={() => setOpen(true)}
        >
          <Upload className="mr-1.5 h-3.5 w-3.5" /> Upload lab report
        </Button>
      </div>

      <Dialog open={open} onOpenChange={(next) => (!next ? close() : undefined)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Upload a lab report</DialogTitle>
            <DialogDescription>
              From a lab outside the clinic. Your clinic checks the values
              before adding them to your record.
            </DialogDescription>
          </DialogHeader>
          <form id="portal-lab-report" className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
            {clinics.length > 1 ? (
              <div className="space-y-1.5">
                <Label htmlFor="portal-lab-clinic" className="text-xs">
                  Clinic
                </Label>
                <select
                  id="portal-lab-clinic"
                  {...register("tenantId")}
                  className="h-9 w-full rounded-md border border-gray-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-900"
                  disabled={isSubmitting}
                >
                  <option value="">Choose your clinic</option>
                  {clinics.map((clinic) => (
                    <option key={clinic.id} value={clinic.id}>
                      {clinic.name}
                    </option>
                  ))}
                </select>
                {errors.tenantId ? (
                  <p className="text-xs text-red-600">{errors.tenantId.message}</p>
                ) : null}
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="portal-lab-name" className="text-xs">
                  Lab name
                </Label>
                <Input
                  id="portal-lab-name"
                  placeholder="e.g. SRL Diagnostics"
                  {...register("externalLabName")}
                  disabled={isSubmitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="portal-lab-date" className="text-xs">
                  Report date
                </Label>
                <Input
                  id="portal-lab-date"
                  type="date"
                  max={getTodayIsoDate()}
                  {...register("reportDate")}
                  disabled={isSubmitting}
                />
                {errors.reportDate ? (
                  <p className="text-xs text-red-600">{errors.reportDate.message}</p>
                ) : null}
              </div>
            </div>
            <div className="space-y-1.5">
              <PatientDocumentsField
                files={files}
                onChange={(next) => {
                  setFiles(next.slice(-1));
                  if (next.length > 0) setFileError(null);
                }}
                disabled={isSubmitting}
              />
              {fileError ? <p className="text-xs text-red-600">{fileError}</p> : null}
            </div>
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" form="portal-lab-report" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Upload className="mr-1.5 h-4 w-4" />
              )}
              Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
