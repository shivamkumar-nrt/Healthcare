"use client";

import { useMemo } from "react";
import {
  Controller,
  useFieldArray,
  useWatch,
  type UseFormReturn,
} from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";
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
import { cn } from "@/components/ui/utils";
import type { DepartmentOption } from "@/services/departments.service";
import { procedureCatalogService } from "@/services/procedure-catalog.service";
import {
  procedurePackagesService,
  type ProcedurePackage,
} from "@/services/procedure-packages.service";
import {
  buildCustomProcedureCatalogPayload,
  createEmptyCustomPackageLine,
  synthPackageCode,
  synthProcedureCode,
  type CustomPackageFormValues,
} from "./schedule-procedure.helpers";

// The minimal procedure-option shape the custom-package builder needs. Both the
// Schedule Procedure form and the in-consultation Add Procedure panel map their
// (wider) catalog options to this shape.
export type CustomPackageProcedureOption = {
  id: string;
  name: string;
  /** Null on a default row such as Aesthetic Consultation. */
  departmentId: string | null;
  totalCost?: number | null;
};

// For a "New" custom-package line: reuse an existing catalog procedure if one
// with the same name already exists in the department (avoids the per-tenant
// unique-name 400), otherwise create it with a minimal name + price payload.
export async function resolveNewLineProcedureId(
  name: string,
  price: string,
  departmentId: string,
  index: number,
): Promise<string> {
  const trimmed = name.trim();
  const search = await procedureCatalogService.listProcedures(
    { search: trimmed, status: "Active" },
    { page: 1, pageSize: 20 },
    { field: "name", direction: "ASC" },
  );
  const match = search.data.find(
    (item) =>
      item.name.trim().toLowerCase() === trimmed.toLowerCase() &&
      item.departmentId === departmentId,
  );
  if (match) {
    return match.id;
  }
  const created = await procedureCatalogService.createProcedure(
    buildCustomProcedureCatalogPayload({
      name: trimmed,
      price,
      departmentId,
      code: synthProcedureCode(index),
    }),
  );
  return created.id;
}

// Creates catalog rows for any "New" lines, then creates a reusable package
// whose price is the auto-sum of the selected procedures.
// The package belongs to `branchId` (the booking's branch): packages are
// branch-based, and one saved without a branch would be listed nowhere.
// Returns the created package (with its expanded procedures[]).
export async function createCustomPackage(
  values: CustomPackageFormValues,
  procedures: CustomPackageProcedureOption[],
  branchId: string | null | undefined,
): Promise<ProcedurePackage> {
  if (!branchId) {
    throw new Error("Select a branch before creating a custom package");
  }
  const proceduresById = new Map(
    procedures.map((item) => [item.id, item] as const),
  );
  const procedureIds: string[] = [];
  const seenExistingIds = new Set<string>();
  let proceduresTotal = 0;
  let newLineIndex = 0;
  for (const line of values.lines) {
    if (line.mode === "existing") {
      if (line.procedureId && !seenExistingIds.has(line.procedureId)) {
        seenExistingIds.add(line.procedureId);
        procedureIds.push(line.procedureId);
        proceduresTotal += Number(
          proceduresById.get(line.procedureId)?.totalCost ?? 0,
        );
      }
    } else {
      const price = Number(line.price || 0);
      proceduresTotal += Number.isFinite(price) ? price : 0;
      const id = await resolveNewLineProcedureId(
        line.name ?? "",
        line.price ?? "0",
        values.departmentId,
        newLineIndex,
      );
      newLineIndex += 1;
      procedureIds.push(id);
    }
  }

  const uniqueProcedureIds = Array.from(new Set(procedureIds));
  if (!uniqueProcedureIds.length) {
    throw new Error("Add at least one procedure to the custom package");
  }

  /*
   * The procedures' own totals are already GST-inclusive, so the package price
   * is their sum and the package carries no GST of its own: the final price is
   * exactly the procedures, the figure this builder shows. Rooms are not
   * charged any more (04-11-2026), so none is asked for or saved.
   */
  const packagePrice = Math.round(proceduresTotal * 100) / 100;

  return procedurePackagesService.createPackage({
    code: synthPackageCode(),
    name: values.name.trim(),
    departmentId: values.departmentId,
    branchId,
    procedureIds: uniqueProcedureIds,
    roomCharges: 0,
    packagePrice,
    gstPercent: 0,
    validityDays: Number(values.validity || 30),
    isActive: true,
  });
}

export function CustomPackageBuilder({
  form,
  procedures,
  departments,
}: {
  form: UseFormReturn<CustomPackageFormValues>;
  procedures: CustomPackageProcedureOption[];
  departments: DepartmentOption[];
}) {
  const {
    control,
    register,
    setValue,
    formState: { errors },
  } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "lines" });
  const departmentId = useWatch({ control, name: "departmentId" });
  const lines = useWatch({ control, name: "lines" });

  const proceduresById = useMemo(() => {
    const map = new Map<string, CustomPackageProcedureOption>();
    procedures.forEach((item) => map.set(item.id, item));
    return map;
  }, [procedures]);

  const departmentProcedures = useMemo(
    () =>
      procedures.filter(
        (item) => !departmentId || item.departmentId === departmentId,
      ),
    [procedures, departmentId],
  );

  const individualTotal = useMemo(() => {
    return (lines ?? []).reduce((sum, line) => {
      if (line.mode === "existing") {
        const proc = line.procedureId
          ? proceduresById.get(line.procedureId)
          : undefined;
        return sum + (proc ? Number(proc.totalCost ?? 0) : 0);
      }
      const price = Number(line.price);
      return sum + (Number.isFinite(price) ? price : 0);
    }, 0);
  }, [lines, proceduresById]);

  const labelClass =
    "mb-2 block text-xs font-medium text-gray-900 dark:text-white";
  const errorClass = "mt-1 text-xs text-red-500";

  return (
    <div className="space-y-5">
      <div className="grid max-w-xl gap-4 md:grid-cols-2">
        <div>
          <Label className={labelClass}>
            Package name <span className="text-red-500">*</span>
          </Label>
          <Input {...register("name")} placeholder="e.g. Knee care bundle" />
          {errors.name?.message ? (
            <p className={errorClass}>{errors.name.message}</p>
          ) : null}
        </div>
        <div>
          <Label className={labelClass}>
            Department <span className="text-red-500">*</span>
          </Label>
          <Controller
            control={control}
            name="departmentId"
            render={({ field }) => (
              <Select value={field.value ?? ""} onValueChange={field.onChange}>
                <SelectTrigger>
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent
                  searchable
                  searchPlaceholder="Search department..."
                >
                  {departments.map((department) => (
                    <SelectItem key={department.id} value={department.id}>
                      {department.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          {errors.departmentId?.message ? (
            <p className={errorClass}>{errors.departmentId.message}</p>
          ) : null}
          <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
            All procedures in a package share one department.
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <Label className={labelClass}>
          Procedures <span className="text-red-500">*</span>
        </Label>
        {departmentId ? null : (
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Select a department first to add procedures.
          </p>
        )}
        <div className="space-y-2">
          {fields.map((field, index) => {
            const line = lines?.[index];
            const mode = line?.mode ?? "existing";
            const lineErrors = errors.lines?.[index];
            const existingProc =
              mode === "existing" && line?.procedureId
                ? proceduresById.get(line.procedureId)
                : undefined;
            return (
              <div
                key={field.id}
                className="rounded-lg border border-gray-200 p-3 dark:border-zinc-800"
              >
                <div className="flex flex-wrap items-start gap-3">
                  <Controller
                    control={control}
                    name={`lines.${index}.mode`}
                    render={({ field: modeField }) => (
                      <div className="inline-flex rounded-md border border-gray-200 bg-gray-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                        {(["existing", "new"] as const).map((value) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() => {
                              modeField.onChange(value);
                              setValue(`lines.${index}.procedureId`, "");
                              setValue(`lines.${index}.name`, "");
                              setValue(`lines.${index}.price`, "");
                            }}
                            className={cn(
                              "h-7 rounded px-2 text-[0.6875rem] font-medium transition",
                              modeField.value === value
                                ? "bg-white text-gray-900 shadow-sm dark:bg-black dark:text-white"
                                : "text-gray-500 dark:text-zinc-400",
                            )}
                          >
                            {value === "existing" ? "Existing" : "New"}
                          </button>
                        ))}
                      </div>
                    )}
                  />

                  {mode === "existing" ? (
                    <div className="min-w-[200px] flex-1">
                      <Controller
                        control={control}
                        name={`lines.${index}.procedureId`}
                        render={({ field: procField }) => (
                          <Select
                            value={procField.value ?? ""}
                            onValueChange={procField.onChange}
                            disabled={!departmentId}
                          >
                            <SelectTrigger>
                              <SelectValue placeholder="Select procedure" />
                            </SelectTrigger>
                            <SelectContent
                              searchable
                              searchPlaceholder="Search procedure..."
                            >
                              {departmentProcedures.length ? (
                                departmentProcedures.map((item) => (
                                  <SelectItem key={item.id} value={item.id}>
                                    {item.name}
                                  </SelectItem>
                                ))
                              ) : (
                                <div className="px-2 py-1.5 text-xs text-gray-500 dark:text-zinc-400">
                                  No procedures in this department
                                </div>
                              )}
                            </SelectContent>
                          </Select>
                        )}
                      />
                      {lineErrors?.procedureId?.message ? (
                        <p className={errorClass}>
                          {lineErrors.procedureId.message}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <>
                      <div className="min-w-[180px] flex-1">
                        <Input
                          {...register(`lines.${index}.name`)}
                          placeholder="New procedure name"
                        />
                        {lineErrors?.name?.message ? (
                          <p className={errorClass}>{lineErrors.name.message}</p>
                        ) : null}
                      </div>
                      <div className="w-28">
                        <Input
                          {...register(`lines.${index}.price`)}
                          placeholder="Price"
                          inputMode="decimal"
                        />
                        {lineErrors?.price?.message ? (
                          <p className={errorClass}>
                            {lineErrors.price.message}
                          </p>
                        ) : null}
                      </div>
                    </>
                  )}

                  {existingProc ? (
                    <div className="w-24 pt-2 text-right text-xs text-gray-600 dark:text-zinc-300">
                      ₹
                      {Number(existingProc.totalCost ?? 0).toLocaleString(
                        "en-IN",
                      )}
                    </div>
                  ) : null}

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-gray-400 hover:text-red-500"
                    onClick={() => remove(index)}
                    disabled={fields.length <= 1}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => append(createEmptyCustomPackageLine())}
          >
            <Plus className="mr-1 h-3.5 w-3.5" /> Add existing
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              append({ mode: "new", procedureId: "", name: "", price: "" })
            }
          >
            <Plus className="mr-1 h-3.5 w-3.5" /> Add new (not in catalog)
          </Button>
        </div>
      </div>

      <div className="grid max-w-md gap-4 md:grid-cols-2">
        <div>
          <Label className={labelClass}>Validity (days)</Label>
          <Input {...register("validity")} inputMode="numeric" />
        </div>
      </div>

      <div className="max-w-2xl rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium text-gray-900 dark:text-white">
            Final price (auto)
          </span>
          <span className="font-semibold text-gray-900 dark:text-white">
            ₹{individualTotal.toLocaleString("en-IN")}
          </span>
        </div>
        <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
          Auto-summed from the selected procedures.
        </p>
        <p className="mt-2 text-[0.6875rem] leading-relaxed text-gray-500 dark:text-zinc-500">
          New procedures are added to the catalog and a reusable package is
          created when you save.
        </p>
      </div>
    </div>
  );
}
