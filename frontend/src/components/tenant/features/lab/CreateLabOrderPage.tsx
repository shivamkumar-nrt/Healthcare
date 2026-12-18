"use client";

// @ts-nocheck
import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { Save, RotateCcw, Plus, Trash2, FlaskConical } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { LAB_SHIMMER_MIN_VISIBLE_MS, LabPageSkeleton } from "@/components/tenant/features/lab/LabPageSkeleton";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { labService, LabMetaOption, LabTest } from "@/services/lab.service";
import {
  emptyLabOrderFormValues,
  labOrderFormSchema,
  availableLabTestsForRow,

  type LabOrderFormValues,
} from "@/components/tenant/features/lab/lab-order-form.validation";
import { displayRef } from "@/lib/display-ref";

export function CreateLabOrderPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const [patients, setPatients] = useState<LabMetaOption[]>([]);
  const [doctors, setDoctors] = useState<LabMetaOption[]>([]);
  const [testsCatalog, setTestsCatalog] = useState<LabTest[]>([]);
  const [loading, setLoading] = useState(true);
  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(labOrderFormSchema),
    defaultValues: emptyLabOrderFormValues,
  });
  const { fields, append, remove } = useFieldArray({
    control,
    name: "tests",
  });

  useEffect(() => {
    const loadData = async () => {
      const startedAt = Date.now();
      try {
        const [patientOptions, doctorOptions, testResponse] = await Promise.all([
          labService.listPatients(),
          labService.listDoctors(),
          labService.listTests({ limit: 200 }),
        ]);
        setPatients(patientOptions);
        setDoctors(doctorOptions);
        setTestsCatalog(testResponse.data);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load lab form data");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };

    void loadData();
  }, []);

  const watchedPatientId = watch("patientId");
  const watchedTests = watch("tests");
  const watchedDiscount = Number(watch("discount") ?? 0);

  const selectedPatient = patients.find((patient) => patient.id === watchedPatientId);
  const selectedTests = (watchedTests ?? [])
    .map((item) => testsCatalog.find((test) => test.id === item.testId))
    .filter((test): test is LabTest => Boolean(test));

  const subtotal = selectedTests.reduce((sum, test) => sum + Number(test.price ?? 0), 0);
  const totalAmount = Math.max(0, subtotal - watchedDiscount);
  // 0 <= discount <= subtotal; the subtotal moves with the tests, so this is
  // checked against the current selection rather than in the static schema.
  const discountExceedsSubtotal =
    Number.isFinite(watchedDiscount) && watchedDiscount > subtotal;
  const discountError =
    errors.discount?.message ??
    (discountExceedsSubtotal
      ? "Discount cannot exceed subtotal amount"
      : undefined);
  const fastingTests = selectedTests.filter((test) => test.fastingRequired);

  const onSubmit = async (values: LabOrderFormValues) => {
    if (Number(values.discount ?? 0) > subtotal) {
      setError("discount", {
        type: "max",
        message: "Discount cannot exceed subtotal amount",
      });
      toast.error("Discount cannot exceed subtotal amount");
      return;
    }
    try {
      await labService.createOrder({
        patientId: values.patientId,
        doctorId: values.doctorId,
        priority: values.priority,
        tests: values.tests.map((test) => ({ testId: test.testId })),
        discount: Number(values.discount ?? 0),
        notes: values.notes,
        clinicalNotes: values.clinicalNotes,
      });
      toast.success("Lab order created successfully");
      navigateTo("/lab/orders");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to create lab order";
      const lowered = message.toLowerCase();
      if (lowered.includes("patient")) {
        setError("patientId", { type: "server", message });
      } else if (lowered.includes("doctor")) {
        setError("doctorId", { type: "server", message });
      } else {
        toast.error(message);
        return;
      }
      toast.error("Please fix the highlighted field and try again");
    }
  };

  /*
   * Create Order with something missing used to do nothing visible: the test
   * row had no error under it and nothing said why the order was not created,
   * so it read as though the order could go without a test.
   */
  const onInvalid = (formErrors: typeof errors) => {
    const duplicateTest =
      Array.isArray(formErrors.tests) &&
      formErrors.tests.some(
        (row) => row?.testId?.message === "This test is already added",
      );
    if (duplicateTest) {
      toast.error("The same test is added more than once — remove the repeat");
      return;
    }

    const missingTest = Boolean(
      formErrors.tests?.message ||
        formErrors.tests?.root?.message ||
        (Array.isArray(formErrors.tests) &&
          formErrors.tests.some((row) => row?.testId)),
    );
    toast.error(
      missingTest
        ? "Select at least one lab test to create the order"
        : "Please fill in the highlighted fields",
    );
  };

  const formatCurrency = (value: number) =>
    `₹${value.toLocaleString("en-IN", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    })}`;

  return (
    <>
      <PageHeader
        title="New Lab Order"
        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Orders", onClick: () => navigateTo("/lab/orders") },
          { label: "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: () => reset(emptyLabOrderFormValues),
            variant: "outline",
          },
          {
            label: "Create Order",
            icon: Save,
            onClick: handleSubmit(onSubmit, onInvalid),
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {loading ? (
        <LabPageSkeleton variant="form" />
      ) : (
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Patient & Doctor
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Select patient and referring doctor.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <FormField label="Patient" error={errors.patientId?.message}>
                  <Controller
                    control={control}
                    name="patientId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue placeholder="Select patient" /></SelectTrigger>
                        <SelectContent>
                          {patients.map((patient) => (
                            <SelectItem key={patient.id} value={patient.id}>
                              {patient.name}
                              {typeof patient.age === "number" ? ` - ${patient.age}y` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {selectedPatient ? (
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-1 pl-1">
                      {displayRef(selectedPatient.id)}
                      {selectedPatient.gender ? ` · ${selectedPatient.gender}` : ""}
                    </p>
                  ) : null}
                </FormField>
                <FormField label="Referring Doctor" error={errors.doctorId?.message}>
                  <Controller
                    control={control}
                    name="doctorId"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue placeholder="Select doctor" /></SelectTrigger>
                        <SelectContent>
                          {doctors.map((doctor) => (
                            <SelectItem key={doctor.id} value={doctor.id}>
                              {doctor.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <FormField label="Priority">
                  <Controller
                    control={control}
                    name="priority"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Routine">Routine</SelectItem>
                          <SelectItem value="Urgent">Urgent</SelectItem>
                          <SelectItem value="STAT">STAT</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <FormField label="Discount (₹)" error={discountError}>
                  <Input
                    type="number"
                    min={0}
                    max={subtotal}
                    aria-invalid={Boolean(discountError)}
                    className={discountError ? "border-red-500 focus-visible:ring-red-500" : undefined}
                    {...register("discount", { setValueAs: (v) => (v === "" || v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v)) })}
                  />
                </FormField>

              </div>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Lab Tests
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Select tests to include in this order.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => append({ testId: "" })}
                className="gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Test
              </Button>
            </div>

            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              <div className="grid grid-cols-[24px_1fr_80px_80px_36px] gap-2 bg-gray-50 dark:bg-zinc-900 px-3 py-2.5 border-b border-gray-200 dark:border-zinc-800">
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>#</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Test</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>TAT</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-right" style={{ fontWeight: 600 }}>Price</span>
                <span />
              </div>

              {fields.map((field, index) => {
                const selectedTest = testsCatalog.find(
                  (test) => test.id === watchedTests?.[index]?.testId,
                );
                return (
                  <div key={field.id} className="grid grid-cols-[24px_1fr_80px_80px_36px] gap-2 items-center px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0">
                    <span className="text-xs text-gray-400 dark:text-zinc-500 text-center">{index + 1}</span>
                    <div>
                      <Controller
                        control={control}
                        name={`tests.${index}.testId`}
                        render={({ field: controllerField }) => (
                          <Select value={controllerField.value} onValueChange={controllerField.onChange}>
                            <SelectTrigger
                              className={`h-9 text-sm ${
                                errors.tests?.[index]?.testId
                                  ? "border-red-500 focus:ring-red-500"
                                  : ""
                              }`}
                              aria-invalid={Boolean(errors.tests?.[index]?.testId)}
                            >
                              <SelectValue placeholder="Select test" />
                            </SelectTrigger>
                            <SelectContent>
                              {/* A test already on another row is not
                                  offered again — it would be run and billed
                                  twice. */}
                              {availableLabTestsForRow(
                                testsCatalog.filter((test) => test.isActive),
                                watchedTests,
                                index,
                              ).map((test) => (

                                  <SelectItem key={test.id} value={test.id}>
                                    {test.name} ({test.shortName})
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                        )}
                      />
                      {errors.tests?.[index]?.testId?.message ? (
                        <p className="mt-0.5 pl-1 text-[0.6875rem] text-red-500">
                          {errors.tests[index]?.testId?.message ===
                          "This test is already added"
                            ? "This test is already added"
                            : "Select a lab test"}
                        </p>
                      ) : null}
                      {selectedTest ? (
                        <div className="flex items-center gap-2 mt-0.5 pl-1">

                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                            {selectedTest.sampleType}
                          </span>
                          {selectedTest.fastingRequired ? (
                            <Badge variant="outline" className="text-[0.5625rem] border-0 px-1 py-0" style={{ backgroundColor: "rgba(245,158,11,0.1)", color: "#f59e0b", fontWeight: 500 }}>
                              Fasting
                            </Badge>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <div className="text-center text-xs text-gray-600 dark:text-zinc-300">
                      {selectedTest ? `${selectedTest.tatHours}h` : "—"}
                    </div>
                    <div className="text-right text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                      {selectedTest ? formatCurrency(selectedTest.price) : "—"}
                    </div>
                    <button
                      type="button"
                      onClick={() => fields.length > 1 && remove(index)}
                      disabled={fields.length <= 1}
                      className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            {fastingTests.length > 0 ? (
              <div className="mt-3 flex items-start gap-2.5 p-3 rounded-lg" style={{ backgroundColor: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.15)" }}>
                <FlaskConical className="w-4 h-4 shrink-0 mt-0.5" style={{ color: "#f59e0b" }} />
                <div>
                  <p className="text-xs" style={{ fontWeight: 600, color: "#f59e0b" }}>Fasting Required</p>
                  <p className="text-[0.625rem] text-gray-600 dark:text-zinc-400 mt-0.5">
                    {fastingTests.map((test) => test.shortName).join(", ")} require fasting.
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Clinical Notes
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Indication and order notes for the lab team.
              </p>
            </div>
            <div className="space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Clinical Notes
                </Label>
                <Textarea rows={4} {...register("clinicalNotes")} placeholder="Why is this order being placed?" />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Internal Notes
                </Label>
                <Textarea rows={4} {...register("notes")} placeholder="Optional internal note" />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Order Summary
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Review pricing before creating the order.
              </p>
            </div>
            <div className="grid md:grid-cols-3 gap-4">
              <SummaryField label="Subtotal" value={formatCurrency(subtotal)} />
              <SummaryField label="Discount" value={formatCurrency(watchedDiscount)} />
              <SummaryField label="Total" value={formatCurrency(totalAmount)} />
            </div>
          </div>
        </div>
      </div>
      )}
    </>
  );
}

function FormField({
  label,
  children,
  error,
}: {
  label: string;
  children: React.ReactNode;
  error?: unknown;
}) {
  return (
    <div>
      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
        {label}
      </Label>
      {children}
      {error ? <p className="mt-1 text-xs text-red-500">{String(error)}</p> : null}
    </div>
  );
}

function SummaryField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 px-4 py-3">
      <p className="text-xs text-gray-500 dark:text-zinc-400 mb-1">{label}</p>
      <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
        {value}
      </p>
    </div>
  );
}
