"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { availableLabTestsForRow } from "@/components/tenant/features/lab/lab-order-form.validation";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { FlaskConical, History, Loader2, Plus, Save, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { getTodayIsoDate } from "@/lib/iso-date";
import { labService } from "@/services/lab.service";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { Textarea } from "@/components/ui/textarea";
import type { LabTest } from "@/services/lab.service";
import {
  QUICK_LAB_TEST_SAMPLE_TYPES,
  buildQuickLabTestPayload,
  consultationLabOrderFormSchema,
  mapSelectedLabTestsToDraftTests,
  quickLabTestSchema,
  type ConsultationLabOrderDraft,
  type ConsultationLabOrderFormValues,
  type PreviousLabTest,
  type QuickLabTestValues,
} from "./consultation-lab-orders.helpers";
import { formatPatientSidebarDate } from "./start-consultation-patient-sidebar.helpers";
import { joinRefs } from "@/lib/display-ref";

export function ConsultationLabOrderPanel({
  open,
  onOpenChange,
  draft,
  patientName,
  patientCode,
  testsCatalog: catalogFromPage,
  onSave,
  onTestCreated,
  previousTests,
  reportedOrderIds = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: ConsultationLabOrderDraft | null;
  patientName: string;
  patientCode: string;
  testsCatalog: LabTest[];
  onSave: (draft: ConsultationLabOrderDraft) => void;
  /** A test the doctor added to the master list from here. */
  onTestCreated?: (test: LabTest) => void;
  /** Each test's last run for this patient: ordering it again is a retest. */
  previousTests?: Map<string, PreviousLabTest>;
  /** This consultation's reported orders; their tests are not edited here. */
  reportedOrderIds?: string[];
}) {
  // A test added from here is listed at once, before the page's list catches
  // up, so the row can show it as chosen.
  const [addedTests, setAddedTests] = useState<LabTest[]>([]);
  const testsCatalog = useMemo(
    () => [
      ...catalogFromPage,
      ...addedTests.filter(
        (added) => !catalogFromPage.some((test) => test.id === added.id),
      ),
    ],
    [addedTests, catalogFromPage],
  );
  // Chosen once its option exists: choosing it in the same render as adding
  // it left the row blank (the list had no option for it yet).
  const pendingChoice = useRef<{ index: number; testId: string } | null>(null);
  const form = useForm<ConsultationLabOrderFormValues>({
    resolver: zodResolver(consultationLabOrderFormSchema),
    defaultValues: {
      labOrderId: draft?.labOrderId,
      priority: draft?.priority ?? "Routine",
      tests:
        draft?.tests.length ? draft.tests.map((test) => ({ testId: test.testId })) : [{ testId: "" }],
      discount: draft?.discount ?? 0,
      notes: draft?.notes ?? "",
      clinicalNotes: draft?.clinicalNotes ?? "",
    },
  });
  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "tests",
  });
  // A report from an outside lab, imported once the order saves.
  const [reportFile, setReportFile] = useState<File | null>(null);
  const [externalTestIds, setExternalTestIds] = useState<string[]>([]);
  const [externalLabName, setExternalLabName] = useState("");
  const [externalReportDate, setExternalReportDate] = useState("");
  const [externalError, setExternalError] = useState<string | null>(null);
  // Which row's test list is open — closed when "Add as a new test" is chosen,
  // so the form for it is not hidden under the list.
  const [openTestRow, setOpenTestRow] = useState<number | null>(null);
  // The row whose search found nothing, and what was typed there.
  const [newTest, setNewTest] = useState<{ index: number; name: string } | null>(
    null,
  );

  useEffect(() => {
    form.reset({
      labOrderId: draft?.labOrderId,
      priority: draft?.priority ?? "Routine",
      tests:
        draft?.tests.length ? draft.tests.map((test) => ({ testId: test.testId })) : [{ testId: "" }],
      discount: draft?.discount ?? 0,
      notes: draft?.notes ?? "",
      clinicalNotes: draft?.clinicalNotes ?? "",
    });
  }, [draft, form]);

  useEffect(() => {
    const choice = pendingChoice.current;
    if (!choice) return;
    if (!testsCatalog.some((test) => test.id === choice.testId)) return;
    pendingChoice.current = null;
    form.setValue(`tests.${choice.index}.testId`, choice.testId, {
      shouldValidate: true,
      shouldDirty: true,
    });
  }, [form, testsCatalog]);

  const watchedValues = useWatch({ control: form.control });
  const watchedTests = watchedValues?.tests;
  const watchedTestRows = useMemo(
    () =>
      (watchedTests ?? []).map((test) => ({
        testId: test?.testId ?? "",
      })),
    [watchedTests],
  );
  const selectedTests = useMemo(
    () =>
      mapSelectedLabTestsToDraftTests(
        {
          priority: watchedValues?.priority ?? "Routine",
          tests: watchedTestRows,
          discount: 0,
          notes: watchedValues?.notes ?? "",
          clinicalNotes: watchedValues?.clinicalNotes ?? "",
          labOrderId: watchedValues?.labOrderId,
        },
        testsCatalog,
      ),
    [
      testsCatalog,
      watchedTestRows,
      watchedValues?.clinicalNotes,
      watchedValues?.labOrderId,
      watchedValues?.notes,
      watchedValues?.priority,
    ],
  );
  const fastingTests = selectedTests.filter((test) => test.fastingRequired);
  const testsRootError = form.formState.errors.tests as
    | { message?: string }
    | undefined;

  const onSubmit = form.handleSubmit((values) => {
    if (!draft) {
      return;
    }
    const tests = mapSelectedLabTestsToDraftTests(values, testsCatalog);
    const coveredTests = externalTestIds.filter((testId) =>
      tests.some((test) => test.testId === testId),
    );
    if (reportFile && coveredTests.length === 0) {
      setExternalError("Tick the tests this outside report covers");
      return;
    }
    if (externalReportDate && externalReportDate > getTodayIsoDate()) {
      setExternalError("The report date cannot be in the future");
      return;
    }

    onSave({
      ...draft,
      labOrderId: values.labOrderId,
      priority: values.priority ?? "Routine",
      tests,
      discount: 0,
      notes: values.notes ?? "",
      clinicalNotes: values.clinicalNotes ?? "",
      externalReport: reportFile
        ? {
            file: reportFile,
            testIds: coveredTests,
            externalLabName: externalLabName.trim(),
            reportDate: externalReportDate,
          }
        : null,
    });
    setReportFile(null);
    setExternalTestIds([]);
    setExternalLabName("");
    setExternalReportDate("");
    setExternalError(null);
    onOpenChange(false);
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen [&>button:last-child]:hidden">
        <SheetHeader variant="brand">
          <div className="flex items-start gap-3 pr-8">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
              <FlaskConical className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <SheetTitle>
                {draft?.labOrderId
                  ? "Edit Lab Order"
                  : reportedOrderIds.length > 0
                    ? "New Lab Order"
                    : "Add Lab Order"}
              </SheetTitle>
              <SheetDescription className="mt-1">
                {!draft?.labOrderId && reportedOrderIds.length > 0
                  ? `${reportedOrderIds.join(", ")} is already reported, so these tests go on a new lab order on the same patient record.`
                  : "Create a real lab order from this consultation without leaving the screen."}
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/40 p-4">
            <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
              Patient Context
            </p>
            <p className="mt-2 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {patientName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">{patientCode}</p>
          </div>

          <form id="consultation-lab-order-form" className="space-y-4" onSubmit={onSubmit}>
            <div>
              <Label className="mb-2 block">Priority</Label>
              <Select
                value={watchedValues?.priority || "Routine"}
                onValueChange={(value) =>
                  form.setValue(
                    "priority",
                    value as ConsultationLabOrderFormValues["priority"],
                    { shouldValidate: true },
                  )
                }
              >
                <SelectTrigger className="h-10 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Routine">Routine</SelectItem>
                  <SelectItem value="Urgent">Urgent</SelectItem>
                  <SelectItem value="STAT">STAT</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <Label>Tests <span className="text-red-500">*</span></Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => append({ testId: "" })}
                >
                  <Plus className="w-3 h-3 mr-1" />
                  Add Test
                </Button>
              </div>
              {fields.map((field, index) => (
                <div key={field.id} className="flex items-start gap-2">
                  <div className="flex-1">
                    <Controller
                      control={form.control}
                      name={`tests.${index}.testId`}
                      render={({ field: controllerField }) => (
                        <Select
                          value={controllerField.value || undefined}
                          onValueChange={controllerField.onChange}
                          open={openTestRow === index}
                          onOpenChange={(isOpen) => setOpenTestRow(isOpen ? index : null)}
                        >
                          <SelectTrigger className="h-10 text-sm">
                            <SelectValue placeholder="Select lab test" />
                          </SelectTrigger>
                          <SelectContent
                            emptyAction={(query) => (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--brand-primary)]/40 px-2.5 py-1 text-xs text-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10"
                                onClick={() => {
                                  setOpenTestRow(null);
                                  setNewTest({ index, name: query });
                                }}
                              >
                                <Plus className="w-3 h-3" /> Add &ldquo;{query}&rdquo; as a new test
                              </button>
                            )}
                          >
                            {/* A test already on another row is not offered
                                again — it would be run and billed twice. */}
                            {availableLabTestsForRow(
                              testsCatalog,
                              watchedTestRows,
                              index,
                            ).map((test) => {
                              const before = previousTests?.get(test.id);
                              return (
                                <SelectItem key={test.id} value={test.id}>
                                  {test.name}
                                  {before ? (
                                    <span className="ml-1.5 text-[0.6875rem] text-violet-600 dark:text-violet-400">
                                      Retest · last {formatPatientSidebarDate(before.orderDate)}
                                    </span>
                                  ) : null}
                                </SelectItem>
                              );
                            })}
                          </SelectContent>

                        </Select>
                      )}
                    />
                    {(() => {
                      // A test done before: this is a retest; show what came of
                      // it last time.
                      const before = previousTests?.get(watchedTestRows[index]?.testId ?? "");
                      return before ? (
                        <p className="mt-1 flex items-start gap-1 text-[0.6875rem] text-violet-700 dark:text-violet-300">
                          <History className="mt-px h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>
                            Retest — last done {formatPatientSidebarDate(before.orderDate)} ({joinRefs([before.orderId, before.status], ", ")}): {before.summary}
                          </span>
                        </p>
                      ) : null;
                    })()}
                    {form.formState.errors.tests?.[index]?.testId ? (
                      <p className="mt-1 text-xs text-red-500">
                        {form.formState.errors.tests[index]?.testId?.message as string}
                      </p>
                    ) : null}
                    {newTest?.index === index ? (
                      <QuickAddLabTest
                        initialName={newTest.name}
                        onCancel={() => setNewTest(null)}
                        onCreated={(test) => {
                          pendingChoice.current = { index, testId: test.id };
                          setAddedTests((current) => [...current, test]);
                          onTestCreated?.(test);
                          setNewTest(null);
                        }}
                      />
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 text-gray-400 hover:text-red-500"
                    disabled={fields.length === 1}
                    onClick={() => remove(index)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
              {typeof testsRootError?.message === "string" ? (
                <p className="text-xs text-red-500">{testsRootError.message}</p>
              ) : null}
            </div>

            {/* No Clinical Notes box: only the Lab Instructions are written
                here (27-10-2026); the consultation's notes stay its own. */}
            <div>
              <Label className="mb-2 block">Lab Instructions</Label>
              <Textarea
                {...form.register("notes")}
                rows={3}
                placeholder="Collection notes, patient instructions, or priority reason"
              />
            </div>

            {/* A report the patient brings from an outside lab. Its tests are
                read by AI for the lab to verify, are not billed, and are
                reported as done at that lab. */}
            <div>
              <Label className="mb-2 block">Outside Lab Report (optional)</Label>
              {draft?.reportFileUrl && !reportFile ? (
                <a
                  href={draft.reportFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mb-2 flex items-center gap-2 rounded-md border border-gray-200 px-3 py-2 text-xs text-[var(--brand-primary)] hover:bg-gray-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                >
                  <FlaskConical className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {draft.reportFileName || "View uploaded report"}
                  </span>
                </a>
              ) : null}
              {reportFile ? (
                <div className="space-y-3 rounded-md border border-gray-200 p-3 dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className="min-w-0 truncate text-gray-700 dark:text-zinc-300"
                      title={reportFile.name}
                    >
                      {reportFile.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setReportFile(null);
                        setExternalError(null);
                      }}
                      className="shrink-0 text-gray-400 hover:text-red-500"
                      aria-label="Remove selected report file"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div>
                    <p className="mb-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                      Tests this report covers
                    </p>
                    {selectedTests.length === 0 ? (
                      <p className="text-xs text-gray-400">Choose the tests above first.</p>
                    ) : (
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {selectedTests.map((test) => (
                          <label
                            key={test.testId}
                            htmlFor={`outside-${test.testId}`}
                            className="flex cursor-pointer items-center gap-2 text-xs text-gray-700 dark:text-zinc-300"
                          >
                            <Checkbox
                              id={`outside-${test.testId}`}
                              checked={externalTestIds.includes(test.testId)}
                              onCheckedChange={(checked) => {
                                setExternalError(null);
                                setExternalTestIds((current) =>
                                  checked === true
                                    ? [...current, test.testId]
                                    : current.filter((id) => id !== test.testId),
                                );
                              }}
                            />
                            <span className="truncate">{test.testName}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Input
                      placeholder="Outside lab, e.g. SRL Diagnostics"
                      value={externalLabName}
                      maxLength={160}
                      onChange={(event) => setExternalLabName(event.target.value)}
                      className="h-9 text-xs"
                      aria-label="Outside lab name"
                    />
                    <Input
                      type="date"
                      max={getTodayIsoDate()}
                      value={externalReportDate}
                      onChange={(event) => setExternalReportDate(event.target.value)}
                      className="h-9 text-xs"
                      aria-label="Report date"
                    />
                  </div>
                  {externalError ? (
                    <p className="text-xs text-red-500">{externalError}</p>
                  ) : null}
                </div>
              ) : (
                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-gray-300 px-3 py-4 text-xs text-gray-500 hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] dark:border-zinc-700 dark:text-zinc-400">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload outside lab report (PDF or image)</span>
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      setReportFile(file);
                      // Start with every chosen test ticked.
                      if (file) setExternalTestIds(selectedTests.map((test) => test.testId));
                    }}
                  />
                </label>
              )}
              <p className="mt-1 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                PDF, PNG, or JPEG, up to 10MB. When you save, AI reads it into the
                ticked tests for the lab to verify; those tests are not billed.
              </p>
            </div>
          </form>

          {fastingTests.length > 0 ? (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/20 p-4">
              <p className="text-xs text-amber-800 dark:text-amber-300" style={{ fontWeight: 600 }}>
                Fasting required
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {fastingTests.map((test) => (
                  <Badge key={test.testId} variant="outline" className="text-[0.6875rem] border-amber-200 text-amber-700 dark:border-amber-900 dark:text-amber-300">
                    {test.testName}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <SheetFooter className="px-6 py-4 border-t border-gray-200 dark:border-zinc-800 shrink-0">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="consultation-lab-order-form" className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white">
            <Save className="w-4 h-4 mr-2" />
            Save Lab Order
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/**
 * A test the catalogue lacks, added from the consultation: it joins the master
 * list (the lab completes its details later) and is chosen on this row.
 */
function QuickAddLabTest({
  initialName,
  onCancel,
  onCreated,
}: {
  initialName: string;
  onCancel: () => void;
  onCreated: (test: LabTest) => void;
}) {
  const quickForm = useForm<QuickLabTestValues>({
    resolver: zodResolver(quickLabTestSchema),
    defaultValues: { name: initialName, sampleType: "Blood", price: 0 },
  });
  const sampleType = useWatch({ control: quickForm.control, name: "sampleType" });
  const { errors, isSubmitting } = quickForm.formState;

  const create = quickForm.handleSubmit(async (values) => {
    try {
      const created = await labService.createTest(
        buildQuickLabTestPayload({
          name: values.name,
          sampleType: values.sampleType,
          price: Number(values.price),
        }),
      );
      toast.success(`${created.name} added to the lab's test list`);
      onCreated(created);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not add the test";
      if (/name/i.test(message)) {
        quickForm.setError("name", { type: "server", message });
      } else {
        toast.error(message);
      }
    }
  });

  return (
    <div className="mt-2 space-y-2 rounded-md border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 p-3">
      <p className="text-[0.6875rem] text-gray-600 dark:text-zinc-300" style={{ fontWeight: 600 }}>
        New test — added to the lab&apos;s test list
      </p>
      <Input
        {...quickForm.register("name")}
        placeholder="Test name"
        className="h-9 text-xs"
        aria-label="Test name"
        disabled={isSubmitting}
      />
      {errors.name ? <p className="text-xs text-red-500">{errors.name.message}</p> : null}
      <div className="grid grid-cols-2 gap-2">
        <Select
          value={sampleType}
          onValueChange={(value) =>
            quickForm.setValue("sampleType", value as QuickLabTestValues["sampleType"], {
              shouldValidate: true,
            })
          }
        >
          <SelectTrigger className="h-9 text-xs" aria-label="Sample type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent hideSearch>
            {QUICK_LAB_TEST_SAMPLE_TYPES.map((type) => (
              <SelectItem key={type} value={type}>
                {type}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          {...quickForm.register("price")}
          type="number"
          min={0}
          step="1"
          placeholder="Price"
          className="h-9 text-xs"
          aria-label="Price"
          disabled={isSubmitting}
        />
      </div>
      {errors.price ? <p className="text-xs text-red-500">{errors.price.message}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-7 text-xs bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
          onClick={() => void create()}
          disabled={isSubmitting}
        >
          {isSubmitting ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Plus className="w-3 h-3 mr-1" />}
          Add test
        </Button>
      </div>
    </div>
  );
}
