"use client";

// @ts-nocheck
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { Save, RotateCcw, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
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
import { labService, sampleTypes, testCategories } from "@/services/lab.service";
import { TaxRateSelect } from "@/components/tenant/features/settings/TaxRateSelect";
import { useTaxRates } from "@/components/tenant/features/settings/use-tax-rates";
import {
  emptyLabTestFormValues,
  labTestRequiredFieldLabels,
  labTestFormSchema,
  type LabTestFormValues,
} from "@/components/tenant/features/lab/test-form.validation";

export function AddTestPage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();

  const isEditing = typeof id === "string" && id.length > 0;
  const [loading, setLoading] = useState(isEditing);
  const {
    register,
    handleSubmit,
    control,
    reset,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(labTestFormSchema),
    defaultValues: emptyLabTestFormValues,
  });
  // The test's GST, from GST & Taxes (04-11-2026); exempt until picked.
  const { rates: taxRates } = useTaxRates();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "parameters",
  });

  useEffect(() => {
    const loadTest = async () => {
      if (!isEditing || typeof id !== "string") {
        reset(emptyLabTestFormValues);
        setLoading(false);
        return;
      }
      const startedAt = Date.now();
      try {
        setLoading(true);
        const test = await labService.getTestById(id);
        reset({
          name: test.name,
          shortName: test.shortName,
          category: test.category,
          department: test.department,
          sampleType: test.sampleType,
          sampleVolume: test.sampleVolume,
          containerType: test.containerType,
          price: test.price,
          cost: test.cost,
          taxRateId: test.taxRateId ?? null,
          tatHours: test.tatHours,
          instructions: test.instructions,
          fastingRequired: test.fastingRequired ? "yes" : "no",
          homeCollection: test.homeCollection ? "yes" : "no",
          reportFormat: test.reportFormat,
          parameters:
            test.parameters.length > 0
              ? test.parameters
              : emptyLabTestFormValues.parameters,
        });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load test");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };

    void loadTest();
  }, [id, isEditing, reset]);

  const onSubmit = async (values: LabTestFormValues) => {
    const payload = {
      name: values.name.trim(),
      shortName: values.shortName.trim().toUpperCase(),
      category: values.category.trim(),
      department: values.department.trim(),
      sampleType: values.sampleType.trim(),
      sampleVolume: values.sampleVolume.trim(),
      containerType: values.containerType.trim(),
      price: Number(values.price),
      cost: Number(values.cost),
      taxRateId: values.taxRateId ?? null,
      tatHours: Number(values.tatHours),
      instructions: values.instructions?.trim() ?? "",
      fastingRequired: values.fastingRequired === "yes",
      homeCollection: values.homeCollection === "yes",
      reportFormat: values.reportFormat,
      isActive: true,
      isPanel: false,
      panelTests: [],
      parameters: values.parameters.map((parameter) => ({
        name: parameter.name.trim(),
        unit: parameter.unit.trim(),
        refRangeMale: parameter.refRangeMale.trim(),
        refRangeFemale: parameter.refRangeFemale.trim(),
      })),
    };

    try {
      if (isEditing && typeof id === "string") {
        await labService.updateTest(id, payload);
        toast.success("Test updated successfully");
      } else {
        await labService.createTest(payload);
        toast.success("Test created successfully");
      }
      navigateTo("/lab/tests");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save test";
      const lowered = message.toLowerCase();
      if (lowered.includes("name")) {
        setError("name", { type: "server", message });
      } else if (lowered.includes("short")) {
        setError("shortName", { type: "server", message });
      } else if (lowered.includes("category")) {
        setError("category", { type: "server", message });
      } else {
        toast.error(message);
        return;
      }
      toast.error("Please fix the highlighted field and try again");
    }
  };

  const handleReset = () => reset(emptyLabTestFormValues);

  return (
    <>
      <PageHeader
        title={isEditing ? "Edit Test" : "New Test"}
        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Test Catalog", onClick: () => navigateTo("/lab/tests") },
          { label: isEditing ? `Edit ${id}` : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
          },
          {
            label: isEditing ? "Update Test" : "Create Test",
            icon: Save,
            onClick: handleSubmit(onSubmit),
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
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Test name, code, category, and department.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <FormField label="Test Name" required error={errors.name?.message}>
                  <Input {...register("name")} placeholder="e.g. Complete Blood Count" />
                </FormField>
                <FormField label="Test Code" required error={errors.shortName?.message}>
                  <Input {...register("shortName")} placeholder="e.g. CBC" />
                </FormField>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <FormField label="Category" required error={errors.category?.message}>
                  <Controller
                    control={control}
                    name="category"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                        <SelectContent>
                          {testCategories.map((category) => (
                            <SelectItem key={category} value={category}>
                              {category}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <FormField label="Department" required error={errors.department?.message}>
                  <Input {...register("department")} placeholder="e.g. Hematology" />
                </FormField>
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Sample & Collection
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Sample type, volume, and collection details.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <FormField label="Sample Type" required error={errors.sampleType?.message}>
                  <Controller
                    control={control}
                    name="sampleType"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
                        <SelectContent>
                          {sampleTypes.map((sampleType) => (
                            <SelectItem key={sampleType} value={sampleType}>
                              {sampleType}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <FormField label="Sample Volume" required error={errors.sampleVolume?.message}>
                  <Input {...register("sampleVolume")} placeholder="e.g. 3 mL" />
                </FormField>
                <FormField label="Container Type" required error={errors.containerType?.message}>
                  <Input {...register("containerType")} placeholder="e.g. EDTA Tube" />
                </FormField>
              </div>
              <div className="grid md:grid-cols-3 gap-4">
                <FormField label="Fasting Required">
                  <Controller
                    control={control}
                    name="fastingRequired"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="no">No</SelectItem>
                          <SelectItem value="yes">Yes</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <FormField label="Home Collection">
                  <Controller
                    control={control}
                    name="homeCollection"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="no">Not Available</SelectItem>
                          <SelectItem value="yes">Available</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
                <FormField label="Report Format">
                  <Controller
                    control={control}
                    name="reportFormat"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Numeric">Numeric</SelectItem>
                          <SelectItem value="Descriptive">Descriptive</SelectItem>
                          <SelectItem value="Image">Image</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </FormField>
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Pricing & Turnaround
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Test price, GST, cost, and turnaround time.
              </p>
            </div>
            <div className="grid md:grid-cols-4 gap-4">
              <FormField label="Price (₹)" error={errors.price?.message}>
                <Input type="number" min={0} {...register("price", { valueAsNumber: true })} />
              </FormField>
              <FormField label="Cost (₹)" error={errors.cost?.message}>
                <Input type="number" min={0} {...register("cost", { valueAsNumber: true })} />
              </FormField>
              <FormField label="TAT (hours)" error={errors.tatHours?.message}>
                <Input type="number" min={0} {...register("tatHours", { valueAsNumber: true })} />
              </FormField>
              <FormField label="GST" error={errors.taxRateId?.message}>
                <Controller
                  control={control}
                  name="taxRateId"
                  render={({ field }) => (
                    <TaxRateSelect
                      rates={taxRates}
                      ariaLabel="GST"
                      value={
                        field.value ??
                        taxRates.find((rate) => rate.isExempt)?.id ??
                        null
                      }
                      onPick={(rate) => field.onChange(rate.id)}
                    />
                  )}
                />
              </FormField>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Test Parameters
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Define measurable parameters with reference ranges.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  append({ name: "", unit: "", refRangeMale: "", refRangeFemale: "" })
                }
                className="gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>

            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
              <div className="grid grid-cols-[24px_1fr_80px_1fr_1fr_36px] gap-2 bg-gray-50 dark:bg-zinc-900 px-3 py-2.5 border-b border-gray-200 dark:border-zinc-800">
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider text-center" style={{ fontWeight: 600 }}>#</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                  Parameter <span className="text-red-500">*</span>
                </span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Unit</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Ref Range (M)</span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>Ref Range (F)</span>
                <span />
              </div>
              {fields.map((field, index) => (
                <div key={field.id} className="grid grid-cols-[24px_1fr_80px_1fr_1fr_36px] gap-2 items-center px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0">
                  <span className="text-xs text-gray-400 dark:text-zinc-500 text-center">{index + 1}</span>
                  <Input {...register(`parameters.${index}.name`)} placeholder="e.g. Hemoglobin" className="h-9 text-sm" />
                  <Input {...register(`parameters.${index}.unit`)} placeholder="g/dL" className="h-9 text-sm" />
                  <Input {...register(`parameters.${index}.refRangeMale`)} placeholder="13.0-17.0" className="h-9 text-sm" />
                  <Input {...register(`parameters.${index}.refRangeFemale`)} placeholder="12.0-15.5" className="h-9 text-sm" />
                  <button
                    type="button"
                    onClick={() => fields.length > 1 && remove(index)}
                    className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-900/20 text-gray-400 hover:text-red-500 transition-colors disabled:opacity-30"
                    disabled={fields.length <= 1}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Instructions
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Patient preparation notes and lab guidance.
              </p>
            </div>
            <div>
              <Textarea {...register("instructions")} rows={5} placeholder="Add any patient preparation instructions" />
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
  required = labTestRequiredFieldLabels.includes(
    label as (typeof labTestRequiredFieldLabels)[number],
  ),
}: {
  label: string;
  children: React.ReactNode;
  error?: unknown;
  required?: boolean;
}) {
  return (
    <div>
      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
        {label}
        {required ? (
          <span className="text-red-500" aria-hidden="true">
            {" "}
            *
          </span>
        ) : null}
      </Label>
      {children}
      {error ? <p className="mt-1 text-xs text-red-500">{String(error)}</p> : null}
    </div>
  );
}
