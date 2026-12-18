"use client";

import { useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { procedureInventoryService } from "@/services/procedure-inventory.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import {
  InventoryFormSection,
  mapProcedureInventoryServerError,
} from "./procedure-inventory-ui";
import { isStockRangeValid } from "./procedure-inventory-validation";

function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-xs text-red-500">{message}</p> : null;
}

/**
 * These inputs are free-text and submitted via `Number(value)`, where an empty
 * string means 0. Without this, a negative quantity reached the API and was stored
 * verbatim — bypassing the "Stock cannot go below zero" rule the adjustment flow
 * enforces — and any non-numeric text silently became NaN.
 */
const nonNegativeNumberField = (label: string) =>
  z
    .string()
    .trim()
    .refine(
      (value) =>
        value === "" || (Number.isFinite(Number(value)) && Number(value) >= 0),
      { message: `${label} must be a number of 0 or more` },
    );

const schema = z.object({
  code: z.string().trim().optional().or(z.literal("")),
  name: z.string().trim().min(2, "Name is required"),
  category: z.enum([
    "Medicine",
    "Consumable",
    "Disposable",
    "Implant",
    "Instrument",
    "Suture",
    "Anesthesia",
  ]),
  unit: z.enum([
    "pcs",
    "ml",
    "mg",
    "strips",
    "vials",
    "sets",
    "pairs",
    "rolls",
    "sachets",
    "ampoules",
    "units",
    "g",
    "kg",
    "L",
    "cylinders",
  ]),
  manufacturer: z.string().trim().optional().or(z.literal("")),
  batchNo: z.string().trim().optional().or(z.literal("")),
  stockQty: nonNegativeNumberField("Stock quantity"),
  minStockLevel: nonNegativeNumberField("Minimum stock level"),
  maxStockLevel: nonNegativeNumberField("Maximum stock level"),
  reorderLevel: nonNegativeNumberField("Reorder level"),
  purchasePrice: nonNegativeNumberField("Purchase price"),
  issuePrice: nonNegativeNumberField("Issue price"),
  expiryDate: z.string().trim().optional().or(z.literal("")),
  locationLabel: z.string().trim().optional().or(z.literal("")),
  supplierId: z.string().trim().optional().or(z.literal("")),
  status: z.enum([
    "In Stock",
    "Low Stock",
    "Out of Stock",
    "Expired",
    "Near Expiry",
  ]),
  usageType: z.enum(["Single Use", "Reusable"]),
  isActive: z.boolean(),
}).refine(
  (values) => isStockRangeValid(values.minStockLevel, values.maxStockLevel),
  {
    path: ["minStockLevel"],
    message: "Minimum stock cannot be more than maximum stock",
  },
);

type FormValues = z.infer<typeof schema>;

const defaultValues: FormValues = {
  code: "",
  name: "",
  category: "Consumable",
  unit: "pcs",
  manufacturer: "",
  batchNo: "",
  stockQty: "0",
  minStockLevel: "0",
  maxStockLevel: "0",
  reorderLevel: "0",
  purchasePrice: "0",
  issuePrice: "0",
  expiryDate: "",
  locationLabel: "",
  supplierId: "",
  status: "In Stock",
  usageType: "Single Use",
  isActive: true,
};

const NONE_OPTION = "__none__";

function toText(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function AddProcedureConsumablePage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const isEditMode = Boolean(id);
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [supplierOptions, consumable] = await Promise.all([
          procedureInventoryService.listSupplierOptions(),
          id
            ? procedureInventoryService.getConsumableById(id)
            : Promise.resolve(null),
        ]);
        setSuppliers(
          supplierOptions.map((item) => ({ id: item.id, name: item.name })),
        );
        if (consumable) {
          reset({
            code: consumable.code,
            name: consumable.name,
            category: consumable.category,
            unit: consumable.unit,
            manufacturer: toText(consumable.manufacturer),
            batchNo: toText(consumable.batchNo),
            stockQty: String(consumable.stockQty),
            minStockLevel: String(consumable.minStockLevel),
            maxStockLevel: String(consumable.maxStockLevel),
            reorderLevel: String(consumable.reorderLevel),
            purchasePrice: String(consumable.purchasePrice),
            issuePrice: String(consumable.issuePrice),
            expiryDate: toText(consumable.expiryDate),
            locationLabel: toText(consumable.locationLabel),
            supplierId: toText(consumable.supplierId),
            status: consumable.status,
            usageType: consumable.usageType ?? "Single Use",
            isActive: consumable.isActive,
          });
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load consumable form",
        );
        navigateTo("/procedure-master/consumables", { replace: true });
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [id, navigateTo, reset]);

  const onSubmit = async (values: FormValues) => {
    const payload = {
      code: values.code || undefined,
      name: values.name,
      category: values.category,
      unit: values.unit,
      manufacturer: values.manufacturer || undefined,
      batchNo: values.batchNo || undefined,
      stockQty: Number(values.stockQty),
      minStockLevel: Number(values.minStockLevel),
      maxStockLevel: Number(values.maxStockLevel),
      reorderLevel: Number(values.reorderLevel),
      purchasePrice: Number(values.purchasePrice),
      issuePrice: Number(values.issuePrice),
      expiryDate: values.expiryDate || undefined,
      locationLabel: values.locationLabel || undefined,
      supplierId: values.supplierId || undefined,
      status: values.status,
      usageType: values.usageType,
      isActive: values.isActive,
    };

    try {
      if (isEditMode && id) {
        const updated = await procedureInventoryService.updateConsumable(
          id,
          payload,
        );
        toast.success(`Consumable "${updated.name}" updated`);
        navigateTo(`/procedure-master/consumables/${updated.id}`, { replace: true });
        return;
      }
      const created = await procedureInventoryService.createConsumable(payload);
      toast.success(`Consumable "${created.name}" created`);
      navigateTo(`/procedure-master/consumables/${created.id}`, { replace: true });
    } catch (error) {
      const message = mapProcedureInventoryServerError(
        error,
        [
          "code",
          "name",
          "category",
          "unit",
          "supplierId",
          "batchNo",
          "usageType",
        ],
        setError,
      );
      toast.error(message);
    }
  };

  if (loading) {
    return <ProcedurePageSkeleton variant="form" />;
  }

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit Consumable" : "Add Consumable"}
        breadcrumbs={[
          {
            label: "Procedure Master",
            onClick: () => navigateTo("/procedure-master/rooms"),
          },
          {
            label: "Consumables",
            onClick: () => navigateTo("/procedure-master/consumables"),
          },
          { label: isEditMode ? "Edit" : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: () => reset(defaultValues),
            variant: "outline",
          },
          {
            label: isEditMode ? "Save Changes" : "Create Consumable",
            icon: Save,
            onClick: () => void handleSubmit(onSubmit)(),
            variant: "primary",
            disabled: isSubmitting,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 pt-4 pb-4">
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden"
        >
          <InventoryFormSection
            title="Basic Information"
            description="Consumable identity, category, unit, and active stock status."
          >
            {errors.root?.message ? (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900/60 dark:bg-red-950/30">
                {errors.root.message}
              </p>
            ) : null}
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Name <span className="text-red-500">*</span>
                </Label>
                <Input {...register("name")} />
                {errors.name?.message && (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.name.message}
                  </p>
                )}
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Code
                </Label>
                <Input {...register("code")} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Category <span className="text-red-500">*</span>
                </Label>
                <Controller
                  control={control}
                  name="category"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[
                          "Medicine",
                          "Consumable",
                          "Disposable",
                          "Implant",
                          "Instrument",
                          "Suture",
                          "Anesthesia",
                        ].map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Unit <span className="text-red-500">*</span>
                </Label>
                <Controller
                  control={control}
                  name="unit"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[
                          "pcs",
                          "ml",
                          "mg",
                          "strips",
                          "vials",
                          "sets",
                          "pairs",
                          "rolls",
                          "sachets",
                          "ampoules",
                          "units",
                          "g",
                          "kg",
                          "L",
                          "cylinders",
                        ].map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Status
                </Label>
                <Controller
                  control={control}
                  name="status"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[
                          "In Stock",
                          "Low Stock",
                          "Out of Stock",
                          "Expired",
                          "Near Expiry",
                        ].map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Usage Type
                </Label>
                <Controller
                  control={control}
                  name="usageType"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Single Use">Single Use</SelectItem>
                        <SelectItem value="Reusable">Reusable</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Stock Controls"
            description="On-hand quantity, stock thresholds, and reorder trigger."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Stock Qty
                </Label>
                <Input type="number" {...register("stockQty")} />
                <FieldError message={errors.stockQty?.message} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Min Stock
                </Label>
                <Input type="number" {...register("minStockLevel")} />
                <FieldError message={errors.minStockLevel?.message} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Max Stock
                </Label>
                <Input type="number" {...register("maxStockLevel")} />
                <FieldError message={errors.maxStockLevel?.message} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Reorder Level
                </Label>
                <Input type="number" {...register("reorderLevel")} />
                <FieldError message={errors.reorderLevel?.message} />
              </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Pricing"
            description="Purchase and issue prices used for procurement and billing."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Purchase Price
                </Label>
                <Input type="number" {...register("purchasePrice")} />
                <FieldError message={errors.purchasePrice?.message} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Issue Price
                </Label>
                <Input type="number" {...register("issuePrice")} />
                <FieldError message={errors.issuePrice?.message} />
              </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Supplier & Batch"
            description="Supplier, storage location, batch, manufacturer, and expiry."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Expiry Date
                </Label>
                <Input type="date" {...register("expiryDate")} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Supplier
                </Label>
                <Controller
                  control={control}
                  name="supplierId"
                  render={({ field }) => (
                    <Select
                      value={field.value || NONE_OPTION}
                      onValueChange={(value) =>
                        field.onChange(value === NONE_OPTION ? "" : value)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select supplier" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_OPTION}>None</SelectItem>
                        {suppliers.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Location
                </Label>
                <Input {...register("locationLabel")} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Manufacturer
                </Label>
                <Input {...register("manufacturer")} />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Batch No
                </Label>
                <Input {...register("batchNo")} />
              </div>
            </div>
          </InventoryFormSection>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
    </>
  );
}
