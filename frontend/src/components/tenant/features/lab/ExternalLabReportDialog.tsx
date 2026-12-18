"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { FileText, Loader2, Send, Sparkles, Upload } from "lucide-react";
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
import { PatientDocumentsField } from "@/components/tenant/features/patients/components/PatientDocumentsField";
import {
  labService,
  type ExternalLabReport,
  type LabOrder,
} from "@/services/lab.service";
import { getTodayIsoDate } from "@/lib/iso-date";
import { joinRefs } from "@/lib/display-ref";

const schema = z.object({
  /**
   * done: the patient brings that lab's report now. toBeDone: the clinic
   * sends the tests out; the report is attached later by the lab, the doctor
   * or the patient.
   */
  mode: z.enum(["done", "toBeDone"]),
  testIds: z.array(z.string()).min(1, "Choose the tests for the outside lab"),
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
  /** A report the patient already uploaded, instead of a new file. */
  documentId: z.string().optional(),
});

type Values = z.infer<typeof schema>;

/**
 * Tests done — or to be done — at an outside lab.
 *
 * To be done: the tests are sent out with no report yet; they leave the bill
 * now and wait for the report (user request, 26-10-2026).
 *
 * The lab or reception attaches the outside report (or picks one the patient
 * uploaded from the portal) and ticks the tests it covers. AI reads the values
 * into those tests for review — they still need Verify like any other result —
 * the tests leave the clinic's bill, and the report names the outside lab.
 */
export function ExternalLabReportDialog({
  order,
  open,
  onClose,
  onImported,
}: {
  order: LabOrder;
  open: boolean;
  onClose: () => void;
  onImported: (order: LabOrder) => void;
}) {
  const openTests = order.tests.filter((test) => !test.verifiedAt);
  const [files, setFiles] = useState<File[]>([]);
  const [fileError, setFileError] = useState<string | null>(null);
  const [patientReports, setPatientReports] = useState<ExternalLabReport[]>([]);
  const {
    register,
    handleSubmit,
    setValue,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      mode: "done",
      testIds: [],
      externalLabName: "",
      reportDate: "",
      documentId: "",
    },
  });
  const testIds = useWatch({ control, name: "testIds" });
  const mode = useWatch({ control, name: "mode" });
  const toBeDone = mode === "toBeDone";
  // Sent out: any test not verified and not already outside. Values typed
  // but not verified are cleared - the outside report becomes the result
  // (27-10-2026: an entered, unverified test could not be sent out).
  const choosableTests = toBeDone
    ? openTests.filter((test) => test.source !== "EXTERNAL")
    : openTests;
  const clearsValues = toBeDone
    ? choosableTests.filter(
        (test) => testIds.includes(test.testId) && (test.results?.length ?? 0) > 0,
      )
    : [];
  const documentId = useWatch({ control, name: "documentId" });

  // Reports the patient uploaded from the portal, newest first.
  useEffect(() => {
    if (!open) return;
    let active = true;
    labService
      .listExternalReports(order.id)
      .then((reports) => {
        if (active) setPatientReports(reports);
      })
      .catch(() => {
        if (active) setPatientReports([]);
      });
    return () => {
      active = false;
    };
  }, [open, order.id]);

  const close = () => {
    if (isSubmitting) return;
    setFiles([]);
    setFileError(null);
    reset();
    onClose();
  };

  const toggleTest = (testId: string) =>
    setValue(
      "testIds",
      testIds.includes(testId)
        ? testIds.filter((id) => id !== testId)
        : [...testIds, testId],
      { shouldValidate: true },
    );

  const chooseReport = (report: ExternalLabReport | null) => {
    setValue("documentId", report?.id ?? "");
    if (report) {
      setFiles([]);
      setFileError(null);
      if (report.externalLabName) setValue("externalLabName", report.externalLabName);
      if (report.reportDate) setValue("reportDate", report.reportDate);
      // The tests AI already read from it, ticked to start with.
      const read = (report.aiExtraction?.tests ?? [])
        .map((test) => test.testId)
        .filter((testId) => openTests.some((test) => test.testId === testId));
      if (read.length > 0) setValue("testIds", read, { shouldValidate: true });
    }
  };

  const onSubmit = async (values: Values) => {
    if (values.mode === "toBeDone") {
      try {
        const result = await labService.sendTestsOutside(order.id, {
          testIds: values.testIds,
          externalLabName: values.externalLabName,
        });
        onImported(result.order);
        toast.success(
          "Sent to the outside lab — attach its report when it comes (lab, doctor or patient).",
          { duration: 8000 },
        );
        if (result.billingMessage) {
          toast.warning(result.billingMessage, { duration: 12000 });
        } else {
          toast.success("Bill adjusted — the outside tests are no longer charged.");
        }
        close();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not send the tests out");
      }
      return;
    }
    if (!values.documentId && files.length === 0) {
      setFileError("Attach the outside lab's report, or choose one the patient uploaded");
      return;
    }
    try {
      const result = values.documentId
        ? await labService.linkExternalReport(order.id, {
            documentId: values.documentId,
            testIds: values.testIds,
            externalLabName: values.externalLabName,
            reportDate: values.reportDate,
          })
        : await labService.importExternalReport(order.id, {
            testIds: values.testIds,
            externalLabName: values.externalLabName,
            reportDate: values.reportDate,
            file: files[0],
          });
      onImported(result.order);
      toast.success(
        result.extractedValues > 0
          ? `Outside report attached — AI read ${result.extractedValues} value${result.extractedValues === 1 ? "" : "s"}. Check them against the report, then Verify.`
          : "Outside report attached — the report is the result. Verify the test to report it.",
        { duration: 8000 },
      );
      if (result.aiMessage) toast.warning(result.aiMessage, { duration: 10000 });
      if (result.billingMessage) {
        toast.warning(result.billingMessage, { duration: 12000 });
      } else {
        toast.success("Bill adjusted — the outside tests are no longer charged.");
      }
      close();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not attach the report");
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? close() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Outside lab</DialogTitle>
          <DialogDescription>
            {joinRefs([order.patientName, order.id])} —{" "}
            {toBeDone
              ? "tests to send to another lab. They come off the bill now; attach the report when it comes."
              : "tests the patient had done at another lab. AI reads the values for you to check and verify; these tests are not billed."}
          </DialogDescription>
        </DialogHeader>

        <form id="external-lab-report" className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-zinc-900" role="radiogroup" aria-label="Outside lab">
            {(
              [
                ["done", "Done at an outside lab"],
                ["toBeDone", "To be done at an outside lab"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                onClick={() => {
                  setValue("mode", value);
                  setValue("testIds", [], { shouldValidate: false });
                  setFileError(null);
                }}
                className={`rounded-md px-2 py-1.5 text-xs transition-colors ${
                  mode === value
                    ? "bg-white text-gray-900 shadow-sm dark:bg-black dark:text-white"
                    : "text-gray-500 hover:text-gray-800 dark:text-zinc-400"
                }`}
                style={{ fontWeight: mode === value ? 600 : 500 }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <Label className="text-xs">
              {toBeDone ? "Tests to be done at the outside lab" : "Tests done at the outside lab"}
            </Label>
            {choosableTests.length === 0 ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {toBeDone
                  ? "No test here can be sent out — each is verified or already outside."
                  : "Every test on this order is already verified."}
              </p>
            ) : (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {choosableTests.map((test) => (
                  <label
                    key={test.testId}
                    htmlFor={`external-test-${test.testId}`}
                    className="flex cursor-pointer items-center gap-2 rounded-md border border-gray-200 px-2.5 py-1.5 text-xs dark:border-zinc-800"
                  >
                    <Checkbox
                      id={`external-test-${test.testId}`}
                      checked={testIds.includes(test.testId)}
                      onCheckedChange={() => toggleTest(test.testId)}
                    />
                    <span className="min-w-0 truncate">
                      {test.testName}
                      {toBeDone && (test.results?.length ?? 0) > 0 ? (
                        <span className="text-gray-400"> · values entered</span>
                      ) : null}
                      {test.source === "EXTERNAL" ? (
                        <span className="text-gray-400">
                          {" · "}
                          {test.externalReportUrl ? "outside" : "awaiting report"}
                        </span>
                      ) : null}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {errors.testIds ? (
              <p className="text-xs text-red-600">{errors.testIds.message}</p>
            ) : null}
            {clearsValues.length > 0 ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                The values entered for {clearsValues.map((test) => test.testName).join(", ")} will
                be cleared; the outside lab&apos;s report becomes the result.
              </p>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="external-lab-name" className="text-xs">
                Outside lab
              </Label>
              <Input
                id="external-lab-name"
                placeholder="e.g. SRL Diagnostics"
                {...register("externalLabName")}
                disabled={isSubmitting}
              />
              {errors.externalLabName ? (
                <p className="text-xs text-red-600">{errors.externalLabName.message}</p>
              ) : null}
            </div>
            <div className={`space-y-1.5 ${toBeDone ? "hidden" : ""}`}>
              <Label htmlFor="external-report-date" className="text-xs">
                Report date
              </Label>
              <Input
                id="external-report-date"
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

          {!toBeDone && patientReports.length > 0 ? (
            <div className="space-y-1.5">
              <Label className="text-xs">Uploaded by the patient</Label>
              <div className="space-y-1.5">
                {patientReports.map((report) => {
                  const chosen = documentId === report.id;
                  const read = report.aiExtraction?.tests.length ?? 0;
                  return (
                    <button
                      key={report.id}
                      type="button"
                      onClick={() => chooseReport(chosen ? null : report)}
                      className={`flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                        chosen
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10"
                          : "border-gray-200 hover:border-[var(--brand-primary)]/50 dark:border-zinc-800"
                      }`}
                    >
                      <FileText className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-gray-900 dark:text-white">
                          {report.title}
                        </span>
                        <span className="block text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                          {[
                            report.uploadedByPatient ? "Patient upload" : "Clinic upload",
                            report.reportDate,
                            report.labOrderId ? `linked to ${report.labOrderId}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      {read > 0 ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-[0.6875rem] text-violet-600">
                          <Sparkles className="h-3 w-3" /> AI read {read}
                        </span>
                      ) : null}
                      {report.fileUrl ? (
                        <a
                          href={report.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(event) => event.stopPropagation()}
                          className="shrink-0 text-[0.6875rem] text-[var(--brand-primary)] hover:underline"
                        >
                          View
                        </a>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {!toBeDone && !documentId ? (
            <div className="space-y-1.5">
              <Label className="text-xs">
                {patientReports.length > 0 ? "Or upload the report" : "The outside report"}
              </Label>
              <PatientDocumentsField
                files={files}
                onChange={(next) => {
                  // One report per import.
                  setFiles(next.slice(-1));
                  if (next.length > 0) setFileError(null);
                }}
                disabled={isSubmitting}
              />
              {fileError ? <p className="text-xs text-red-600">{fileError}</p> : null}
            </div>
          ) : null}
        </form>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="external-lab-report"
            disabled={isSubmitting || choosableTests.length === 0}
          >
            {isSubmitting ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
            ) : toBeDone ? (
              <Send className="mr-1.5 h-4 w-4" />
            ) : (
              <Upload className="mr-1.5 h-4 w-4" />
            )}
            {toBeDone ? "Send to outside lab" : <>Attach &amp; read</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
