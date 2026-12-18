"use client";

import { useCallback, useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Layers, Package, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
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
import { departmentsService } from "@/services/departments.service";
import { medicalMastersService } from "@/services/medical-masters.service";
import { procedureCatalogService } from "@/services/procedure-catalog.service";
import { MaterialSearchInput } from "@/components/tenant/features/procedures/components/MaterialSearchInput";
import { EquipmentSearchInput } from "@/components/tenant/features/procedures/components/EquipmentSearchInput";
import { NamedMedicalMasterSearchInput } from "@/components/tenant/features/procedures/components/NamedMedicalMasterSearchInput";
import {
  PROCEDURE_ANESTHESIA_OPTIONS,
  PROCEDURE_CATEGORY_OPTIONS,
  PROCEDURE_SESSION_STATUS_OPTIONS,
  calculateProcedureGstAmount,
  calculateProcedureTotalCost,
  createEmptyEquipmentRow,
  createEmptyMaterialRow,
  createEmptySessionRow,
  emptyProcedureCatalogFormValues,
  mapProcedureCatalogServerError,
  procedureCatalogFormSchema,
  toProcedureCatalogFormValues,
  toProcedureCatalogPayload,
  type ProcedureCatalogFormValues,
} from "./procedure-catalog.helpers";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { TaxRateSelect } from "@/components/tenant/features/settings/TaxRateSelect";
import {
  taxRateForMaster,
  taxTermsOf,
} from "@/components/tenant/features/settings/tax-rates.helpers";
import { useTaxRates } from "@/components/tenant/features/settings/use-tax-rates";

type DepartmentOption = { id: string; name: string };

export function AddProcedurePage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const isEditMode = Boolean(id);
  const [loading, setLoading] = useState(true);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [initialValues, setInitialValues] =
    useState<ProcedureCatalogFormValues>(emptyProcedureCatalogFormValues);

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ProcedureCatalogFormValues>({
    resolver: zodResolver(procedureCatalogFormSchema),
    defaultValues: emptyProcedureCatalogFormValues,
  });

  const anesthesiaRequired = watch("anesthesiaRequired");
  const baseCost = watch("baseCost");
  const gstPercent = watch("gstPercent");
  const taxRateId = watch("taxRateId");
  const { rates: taxRates } = useTaxRates();
  const equipmentItems = watch("equipmentRequired");
  const materialItems = watch("materialsRequired");
  const preOpItems = watch("preOpChecklist");
  const postOpItems = watch("postOpInstructions");
  const sessionItems = watch("sessions");

  useEffect(() => {
    const loadPageData = async () => {
      try {
        setLoading(true);
        const departmentsResponse =
          await departmentsService.getDepartmentOptions();
        setDepartments(
          departmentsResponse.map((department) => ({
            id: department.id,
            name: department.name,
          })),
        );

        if (!id) {
          setInitialValues(emptyProcedureCatalogFormValues);
          reset(emptyProcedureCatalogFormValues);
          return;
        }

        const procedure = await procedureCatalogService.getProcedureById(id);
        const formValues = toProcedureCatalogFormValues(procedure);
        setInitialValues(formValues);
        reset(formValues);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load procedure",
        );
        navigateTo("/procedures/catalog", { replace: true });
      } finally {
        setLoading(false);
      }
    };

    void loadPageData();
  }, [id, navigateTo, reset]);

  const setStringArrayValue = useCallback(
    (field: "preOpChecklist" | "postOpInstructions", values: string[]) => {
      setValue(field, values, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    },
    [setValue],
  );

  const updateStringArrayItem = useCallback(
    (
      field: "preOpChecklist" | "postOpInstructions",
      index: number,
      nextValue: string,
    ) => {
      const source = [...watch(field)];
      source[index] = nextValue;
      setStringArrayValue(field, source);
    },
    [setStringArrayValue, watch],
  );

  const addStringArrayItem = useCallback(
    (field: "preOpChecklist" | "postOpInstructions") => {
      setStringArrayValue(field, [...watch(field), ""]);
    },
    [setStringArrayValue, watch],
  );

  const removeStringArrayItem = useCallback(
    (field: "preOpChecklist" | "postOpInstructions", index: number) => {
      const source = watch(field);
      const next = source.filter((_, currentIndex) => currentIndex !== index);
      setStringArrayValue(field, next.length > 0 ? next : [""]);
    },
    [setStringArrayValue, watch],
  );

  const updateEquipmentField = useCallback(
    <
      TField extends
        keyof ProcedureCatalogFormValues["equipmentRequired"][number],
    >(
      index: number,
      field: TField,
      value: ProcedureCatalogFormValues["equipmentRequired"][number][TField],
    ) => {
      setValue(`equipmentRequired.${index}.${field}` as never, value as never, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    },
    [setValue],
  );

  const updateMaterialField = useCallback(
    <
      TField extends
        keyof ProcedureCatalogFormValues["materialsRequired"][number],
    >(
      index: number,
      field: TField,
      value: ProcedureCatalogFormValues["materialsRequired"][number][TField],
    ) => {
      setValue(`materialsRequired.${index}.${field}` as never, value as never, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    },
    [setValue],
  );

  const addEquipmentItem = useCallback(() => {
    setValue(
      "equipmentRequired",
      [...equipmentItems, createEmptyEquipmentRow()],
      {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      },
    );
  }, [equipmentItems, setValue]);

  const removeEquipmentItem = useCallback(
    (index: number) => {
      const next = equipmentItems.filter(
        (_item, currentIndex) => currentIndex !== index,
      );
      setValue(
        "equipmentRequired",
        next.length > 0 ? next : [createEmptyEquipmentRow()],
        {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        },
      );
    },
    [equipmentItems, setValue],
  );

  const addMaterialItem = useCallback(() => {
    setValue(
      "materialsRequired",
      [...materialItems, createEmptyMaterialRow()],
      {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      },
    );
  }, [materialItems, setValue]);

  const removeMaterialItem = useCallback(
    (index: number) => {
      const next = materialItems.filter(
        (_item, currentIndex) => currentIndex !== index,
      );
      setValue(
        "materialsRequired",
        next.length > 0 ? next : [createEmptyMaterialRow()],
        {
          shouldDirty: true,
          shouldTouch: true,
          shouldValidate: true,
        },
      );
    },
    [materialItems, setValue],
  );

  const updateMaterialName = useCallback(
    (index: number, nextValue: string) => {
      updateMaterialField(index, "name", nextValue);
      const current = materialItems[index];
      if (!current) {
        return;
      }

      if (!current.category) {
        updateMaterialField(index, "category", "Consumable");
      }
      if (!current.unit) {
        updateMaterialField(index, "unit", "pcs");
      }
      if (!current.unitCost) {
        updateMaterialField(index, "unitCost", "0");
      }
    },
    [materialItems, updateMaterialField],
  );

  const updateSessionField = useCallback(
    <TField extends keyof ProcedureCatalogFormValues["sessions"][number]>(
      index: number,
      field: TField,
      value: ProcedureCatalogFormValues["sessions"][number][TField],
    ) => {
      setValue(`sessions.${index}.${field}` as never, value as never, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    },
    [setValue],
  );

  const addSessionItem = useCallback(() => {
    setValue("sessions", [...sessionItems, createEmptySessionRow()], {
      shouldDirty: true,
      shouldTouch: true,
      shouldValidate: true,
    });
  }, [sessionItems, setValue]);

  const removeSessionItem = useCallback(
    (index: number) => {
      const next = sessionItems.filter(
        (_item, currentIndex) => currentIndex !== index,
      );
      setValue("sessions", next, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    },
    [sessionItems, setValue],
  );

  const handleReset = useCallback(() => {
    reset(initialValues);
  }, [initialValues, reset]);

  const gstAmount = calculateProcedureGstAmount({ baseCost, gstPercent });
  const totalCost = calculateProcedureTotalCost({ baseCost, gstPercent });

  const onSubmit = async (values: ProcedureCatalogFormValues) => {
    try {
      const payload = toProcedureCatalogPayload(values);
      if (isEditMode && id) {
        const updated = await procedureCatalogService.updateProcedure(
          id,
          payload,
        );
        toast.success(`Procedure "${updated.name}" updated`);
        navigateTo(`/procedures/catalog/${updated.id}`, { replace: true });
        return;
      }

      const created = await procedureCatalogService.createProcedure(payload);
      toast.success(`Procedure "${created.name}" created`);
      navigateTo(`/procedures/catalog/${created.id}`, { replace: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save procedure";
      mapProcedureCatalogServerError(message, (field, issue) => {
        if (field === "root") {
          setError("root", issue);
          return;
        }
        setError(field, issue);
      });
      toast.error(message);
    }
  };

  if (loading) {
    return <ProcedurePageSkeleton variant="form" />;
  }

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit Procedure" : "New Procedure"}
        breadcrumbs={[
          {
            label: "Procedures",
            onClick: () => navigateTo("/procedures/catalog"),
          },
          {
            label: "Catalog",
            onClick: () => navigateTo("/procedures/catalog"),
          },
          { label: isEditMode ? `Edit ${id}` : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
          },
          {
            label: isEditMode ? "Update" : "Create Procedure",
            icon: Save,
            onClick: () => {
              void handleSubmit(onSubmit)();
            },
            variant: "primary",
            disabled: isSubmitting,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden"
        >
          {errors.root?.message ? (
            <div className="px-4 md:px-6 py-3 text-sm text-red-600 border-b border-red-200 bg-red-50 dark:bg-red-950/30 dark:border-red-900/60">
              {errors.root.message}
            </div>
          ) : null}

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Name, code, category, and department.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Procedure Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    {...register("name")}
                    placeholder="e.g. Knee Arthroscopy"
                  />
                  {errors.name?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.name.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Code <span className="text-red-500">*</span>
                  </Label>
                  <Input {...register("code")} placeholder="PROC-001" />
                  {errors.code?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.code.message}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Category <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    control={control}
                    name="category"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select category" />
                        </SelectTrigger>
                        <SelectContent>
                          {PROCEDURE_CATEGORY_OPTIONS.map((category) => (
                            <SelectItem key={category} value={category}>
                              {category}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Department <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    control={control}
                    name="departmentId"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select department" />
                        </SelectTrigger>
                        <SelectContent>
                          {departments.map((department) => (
                            <SelectItem
                              key={department.id}
                              value={department.id}
                            >
                              {department.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.departmentId?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.departmentId.message}
                    </p>
                  ) : null}
                </div>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Description
                </Label>
                <Textarea
                  {...register("description")}
                  placeholder="Brief description of the procedure..."
                  rows={3}
                />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Clinical Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Duration, anesthesia, and consent requirements.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Duration (mins) <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    type="number"
                    min={1}
                    {...register("estimatedDurationMinutes")}
                  />
                  {errors.estimatedDurationMinutes?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.estimatedDurationMinutes.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Anesthesia Required
                  </Label>
                  <Controller
                    control={control}
                    name="anesthesiaRequired"
                    render={({ field }) => (
                      <Select
                        value={field.value ? "yes" : "no"}
                        onValueChange={(next) => {
                          const required = next === "yes";
                          field.onChange(required);
                          if (!required) {
                            setValue("anesthesiaType", "None", {
                              shouldDirty: true,
                              shouldValidate: true,
                            });
                          }
                        }}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="no">No</SelectItem>
                          <SelectItem value="yes">Yes</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                {anesthesiaRequired ? (
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Anesthesia Type
                    </Label>
                    <Controller
                      control={control}
                      name="anesthesiaType"
                      render={({ field }) => (
                        <Select
                          value={field.value}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PROCEDURE_ANESTHESIA_OPTIONS.filter(
                              (option) => option !== "None",
                            ).map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.anesthesiaType?.message ? (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.anesthesiaType.message}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Consent Required
                  </Label>
                  <Controller
                    control={control}
                    name="consentRequired"
                    render={({ field }) => (
                      <Select
                        value={field.value ? "yes" : "no"}
                        onValueChange={(next) => field.onChange(next === "yes")}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="yes">Yes</SelectItem>
                          <SelectItem value="no">No</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  <Layers className="w-3.5 h-3.5 inline-block mr-1.5 -mt-0.5" />
                  Sessions
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Break the procedure into sessions the patient visits for over
                  multiple appointments. Visit dates are set later during
                  appointment booking.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addSessionItem}
                className="gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add Session
              </Button>
            </div>
            {sessionItems.length === 0 ? (
              <div className="border border-dashed border-gray-200 dark:border-zinc-800 rounded-lg px-3 py-6 text-center text-xs text-gray-500 dark:text-zinc-400">
                No sessions added. Add a session if this procedure spans multiple
                visits.
              </div>
            ) : (
              <div className="space-y-3">
                {sessionItems.map((item, index) => (
                  <div
                    key={`session-${index}`}
                    className="border border-gray-200 dark:border-zinc-800 rounded-lg p-3 bg-gray-50/50 dark:bg-zinc-900/30"
                  >
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span
                        className="text-xs text-gray-900 dark:text-white px-2 py-0.5 rounded bg-white dark:bg-black border border-gray-200 dark:border-zinc-800"
                        style={{ fontWeight: 600 }}
                      >
                        Session {index + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <Select
                          value={item.status}
                          onValueChange={(next) =>
                            updateSessionField(
                              index,
                              "status",
                              next as ProcedureCatalogFormValues["sessions"][number]["status"],
                            )
                          }
                        >
                          <SelectTrigger className="h-8 w-36 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PROCEDURE_SESSION_STATUS_OPTIONS.map((status) => (
                              <SelectItem key={status} value={status}>
                                {status}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-gray-400 hover:text-red-500"
                          onClick={() => removeSessionItem(index)}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-3">
                      <div>
                        <Label className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mb-1 block uppercase tracking-wider">
                          Session Name <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          value={item.name}
                          onChange={(event) =>
                            updateSessionField(index, "name", event.target.value)
                          }
                          placeholder="e.g. Consultation & Assessment"
                          className="h-8 text-xs"
                        />
                        {errors.sessions?.[index]?.name?.message ? (
                          <p className="mt-1 text-xs text-red-500">
                            {errors.sessions[index]?.name?.message}
                          </p>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mb-1 block uppercase tracking-wider">
                            Duration (mins)
                          </Label>
                          <Input
                            type="number"
                            min={1}
                            max={1440}
                            step={1}
                            value={item.estimatedDurationMinutes}
                            onChange={(event) =>
                              updateSessionField(
                                index,
                                "estimatedDurationMinutes",
                                event.target.value,
                              )
                            }
                            placeholder="e.g. 45"
                            className="h-8 text-xs"
                          />
                          {errors.sessions?.[index]?.estimatedDurationMinutes
                            ?.message ? (
                            <p className="mt-1 text-xs text-red-500">
                              {
                                errors.sessions[index]?.estimatedDurationMinutes
                                  ?.message
                              }
                            </p>
                          ) : null}
                        </div>
                        <div>
                          <Label className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mb-1 block uppercase tracking-wider">
                            Gap Before Next (days)
                          </Label>
                          <Input
                            type="number"
                            min={0}
                            max={365}
                            step={1}
                            value={item.recommendedGapDays}
                            onChange={(event) =>
                              updateSessionField(
                                index,
                                "recommendedGapDays",
                                event.target.value,
                              )
                            }
                            placeholder="e.g. 7"
                            className="h-8 text-xs"
                          />
                          {errors.sessions?.[index]?.recommendedGapDays
                            ?.message ? (
                            <p className="mt-1 text-xs text-red-500">
                              {
                                errors.sessions[index]?.recommendedGapDays
                                  ?.message
                              }
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div>
                        <Label className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mb-1 block uppercase tracking-wider">
                          Notes
                        </Label>
                        <Input
                          value={item.description}
                          onChange={(event) =>
                            updateSessionField(
                              index,
                              "description",
                              event.target.value,
                            )
                          }
                          placeholder="What happens in this session..."
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3
                className="text-sm text-gray-900 dark:text-white mb-1"
                style={{ fontWeight: 600 }}
              >
                Pricing
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Base cost for the procedure.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Price (INR) <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="number"
                  min={0}
                  {...register("baseCost")}
                  placeholder="0"
                />
                {errors.baseCost?.message ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.baseCost.message}
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Tax
                </Label>
                {/* From General Settings → GST & Taxes (04-11-2026). */}
                <TaxRateSelect
                  rates={taxRates}
                  value={
                    taxRateForMaster(taxRates, {
                      taxRateId,
                      gstPercent: gstPercent ?? "0",
                    })?.id ?? null
                  }
                  onPick={(rate) => {
                    const terms = taxTermsOf(rate);
                    setValue("taxRateId", terms.taxRateId, { shouldDirty: true });
                    setValue("gstPercent", terms.gstPercent, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  }}
                />
                {errors.gstPercent?.message ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.gstPercent.message}
                  </p>
                ) : null}
              </div>
              <div className="md:col-span-2 text-xs text-gray-600 dark:text-zinc-400">
                GST amount: INR {gstAmount.toLocaleString("en-IN")} | Total: INR{" "}
                {totalCost.toLocaleString("en-IN")}
              </div>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  Equipment Required
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  List of equipment needed for this procedure.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addEquipmentItem}
                className="gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>
            <div className="space-y-2">
              {equipmentItems.map((item, index) => (
                <div
                  key={`equipment-${index}`}
                  className="flex items-center gap-2"
                >
                  <span className="text-xs text-gray-400 dark:text-zinc-500 w-6 text-center">
                    {index + 1}
                  </span>
                  <div className="flex-1">
                    <EquipmentSearchInput
                      value={item.label}
                      onChange={(nextValue) => {
                        updateEquipmentField(index, "equipmentId", "");
                        updateEquipmentField(index, "label", nextValue);
                        updateEquipmentField(
                          index,
                          "quantity",
                          item.quantity || "1",
                        );
                        if (item.notes) {
                          updateEquipmentField(index, "notes", "");
                        }
                      }}
                      onSelect={(selected) => {
                        updateEquipmentField(
                          index,
                          "equipmentId",
                          selected.id ?? "",
                        );
                        updateEquipmentField(index, "label", selected.label);
                        updateEquipmentField(
                          index,
                          "quantity",
                          item.quantity || "1",
                        );
                        if (item.notes) {
                          updateEquipmentField(index, "notes", "");
                        }
                      }}
                      loadSuggestions={async (query) => {
                        const suggestions =
                          await procedureCatalogService.getEquipmentSuggestions(
                            {
                              search: query,
                              limit: 10,
                            },
                          );
                        return suggestions.map((entry) => ({
                          id:
                            typeof entry.equipmentId === "string"
                              ? entry.equipmentId
                              : undefined,
                          label: entry.label,
                        }));
                      }}
                      requireSelection
                      selectedId={item.equipmentId}
                      placeholder="Search equipment..."
                    />
                    {errors.equipmentRequired?.[index]?.label?.message ? (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.equipmentRequired[index]?.label?.message}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-gray-400 hover:text-red-500"
                    onClick={() => removeEquipmentItem(index)}
                    disabled={equipmentItems.length <= 1}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  <Package className="w-3.5 h-3.5 inline-block mr-1.5 -mt-0.5" />
                  Materials & Consumables
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Items used during the procedure (medicines, disposables,
                  implants, etc.)
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={addMaterialItem}
                className="gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </Button>
            </div>
            <div className="space-y-3">
              {materialItems.map((item, index) => (
                <div
                  key={`material-${index}`}
                  className="border border-gray-200 dark:border-zinc-800 rounded-lg p-3 bg-gray-50/50 dark:bg-zinc-900/30"
                >
                  <div className="grid grid-cols-[1fr_auto_auto] gap-3 items-end">
                    <div>
                      <Label className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mb-1 block uppercase tracking-wider">
                        Item Name
                      </Label>
                      <MaterialSearchInput
                        value={item.name}
                        onChange={(nextValue) => {
                          updateMaterialField(index, "consumableId", "");
                          updateMaterialName(index, nextValue);
                        }}
                        onSelect={(selected) => {
                          updateMaterialField(
                            index,
                            "consumableId",
                            selected.id ?? "",
                          );
                          updateMaterialField(index, "name", selected.name);
                          updateMaterialField(
                            index,
                            "category",
                            selected.category,
                          );
                          updateMaterialField(index, "unit", selected.unit);
                          updateMaterialField(
                            index,
                            "unitCost",
                            String(selected.unitCost),
                          );
                        }}
                        loadSuggestions={async (query) => {
                          const suggestions =
                            await procedureCatalogService.getMaterialSuggestions(
                              {
                                search: query,
                                limit: 10,
                              },
                            );
                          return suggestions.map((entry) => ({
                            id:
                              typeof entry.consumableId === "string"
                                ? entry.consumableId
                                : undefined,
                            name: entry.name,
                            category: entry.category,
                            unit: entry.unit,
                            unitCost: entry.unitCost,
                          }));
                        }}
                        requireSelection
                        selectedId={item.consumableId}
                        placeholder="Search items..."
                      />
                      {errors.materialsRequired?.[index]?.name?.message ? (
                        <p className="mt-1 text-xs text-red-500">
                          {errors.materialsRequired[index]?.name?.message}
                        </p>
                      ) : null}
                    </div>
                    <div className="w-24">
                      <Label className="text-[0.625rem] text-gray-500 dark:text-zinc-400 mb-1 block uppercase tracking-wider">
                        Qty
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        value={item.quantity}
                        onChange={(event) =>
                          updateMaterialField(
                            index,
                            "quantity",
                            event.target.value,
                          )
                        }
                        placeholder="0"
                        className="h-8 text-xs"
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            addMaterialItem();
                          }
                        }}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-gray-400 hover:text-red-500 mb-0"
                      onClick={() => removeMaterialItem(index)}
                      disabled={materialItems.length <= 1}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  Pre-Op Checklist
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Items to verify before the procedure.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => addStringArrayItem("preOpChecklist")}
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" /> Add
              </Button>
            </div>
            <div className="space-y-2">
              {preOpItems.map((item, index) => (
                <div
                  key={`pre-op-${index}`}
                  className="flex items-center gap-2"
                >
                  <span className="text-xs text-gray-400 dark:text-zinc-500 w-6 text-center">
                    {index + 1}
                  </span>
                  <div className="flex-1">
                    <NamedMedicalMasterSearchInput
                      value={item}
                      onChange={(nextValue) =>
                        updateStringArrayItem(
                          "preOpChecklist",
                          index,
                          nextValue,
                        )
                      }
                      onSelect={(selected) =>
                        updateStringArrayItem(
                          "preOpChecklist",
                          index,
                          selected.name,
                        )
                      }
                      loadSuggestions={(query) =>
                        medicalMastersService.lookupNamedMaster(
                          "pre-op-checklists",
                          {
                            search: query,
                            limit: 10,
                          },
                        )
                      }
                      onEnterNewItem={() =>
                        addStringArrayItem("preOpChecklist")
                      }
                      placeholder="Search pre-op checklist..."
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-gray-400 hover:text-red-500"
                    onClick={() =>
                      removeStringArrayItem("preOpChecklist", index)
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  Post-Op Instructions
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Instructions for patient after the procedure.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => addStringArrayItem("postOpInstructions")}
              >
                <Plus className="w-3.5 h-3.5 mr-1.5" /> Add
              </Button>
            </div>
            <div className="space-y-2">
              {postOpItems.map((item, index) => (
                <div
                  key={`post-op-${index}`}
                  className="flex items-center gap-2"
                >
                  <span className="text-xs text-gray-400 dark:text-zinc-500 w-6 text-center">
                    {index + 1}
                  </span>
                  <div className="flex-1">
                    <NamedMedicalMasterSearchInput
                      value={item}
                      onChange={(nextValue) =>
                        updateStringArrayItem(
                          "postOpInstructions",
                          index,
                          nextValue,
                        )
                      }
                      onSelect={(selected) =>
                        updateStringArrayItem(
                          "postOpInstructions",
                          index,
                          selected.name,
                        )
                      }
                      loadSuggestions={(query) =>
                        medicalMastersService.lookupNamedMaster(
                          "post-op-instructions",
                          {
                            search: query,
                            limit: 10,
                          },
                        )
                      }
                      onEnterNewItem={() =>
                        addStringArrayItem("postOpInstructions")
                      }
                      placeholder="Search post-op instructions..."
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-gray-400 hover:text-red-500"
                    onClick={() =>
                      removeStringArrayItem("postOpInstructions", index)
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
    </>
  );
}
