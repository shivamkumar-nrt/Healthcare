"use client";

import { useEffect, useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Button } from "@/components/ui/button";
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
import { procedureInventoryService } from "@/services/procedure-inventory.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { MaterialSearchInput } from "./components/MaterialSearchInput";
import { TaxRateSelect } from "@/components/tenant/features/settings/TaxRateSelect";
import {
  taxRateForMaster,
  taxTermsOf,
} from "@/components/tenant/features/settings/tax-rates.helpers";
import { useTaxRates } from "@/components/tenant/features/settings/use-tax-rates";
import {
  InventoryFormSection,
  mapProcedureInventoryServerError,
} from "./procedure-inventory-ui";

const NONE_OPTION = "__none__";

const itemSchema = z.object({
  consumableId: z.string().trim().min(1, "Consumable is required"),
  consumableName: z.string().trim().optional().or(z.literal("")),
  /** The consumable's own unit (ml, pcs, vials…); the qty is counted in it. */
  unit: z.string().trim().optional().or(z.literal("")),
  // Stock is kept in whole units of the consumable's unit, as the server does.
  qty: z
    .string()
    .trim()
    .min(1, "Quantity is required")
    .refine(
      (value) => /^\d+$/.test(value) && Number(value) >= 1,
      "Quantity must be a whole number of at least 1",
    ),
  unitPrice: z.string().trim().min(1, "Unit price is required"),
  gstPercent: z.string().trim().optional().or(z.literal("")),
});

const schema = z.object({
  supplierId: z.string().trim().min(1, "Supplier is required"),
  orderDate: z.string().trim().min(1, "Order date is required"),
  expectedDelivery: z.string().trim().optional().or(z.literal("")),
  notes: z.string().trim().optional().or(z.literal("")),
  items: z.array(itemSchema).min(1, "At least one item is required"),
});

type FormValues = z.infer<typeof schema>;

const emptyItem: FormValues["items"][number] = {
  consumableId: "",
  consumableName: "",
  unit: "",
  qty: "1",
  unitPrice: "0",
  gstPercent: "0",
};

const defaultValues: FormValues = {
  supplierId: "",
  orderDate: new Date().toISOString().slice(0, 10),
  expectedDelivery: "",
  notes: "",
  items: [emptyItem],
};

function toText(value: unknown) {
  return typeof value === "string" ? value : "";
}

function toNotes(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function AddProcedurePurchaseOrderPage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const isEditMode = Boolean(id);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [initialValues, setInitialValues] = useState<FormValues>(defaultValues);
  const [loading, setLoading] = useState(true);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues,
  });

  const { rates: taxRates } = useTaxRates();
  const { fields, append, remove } = useFieldArray({
    control,
    name: "items",
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [supplierResponse, purchaseOrder] =
          await Promise.all([
            procedureInventoryService.listSupplierOptions(),
            id
              ? procedureInventoryService.getPurchaseOrderById(id)
              : Promise.resolve(null),
          ]);

        setSuppliers(supplierResponse.map((item) => ({ id: item.id, name: item.name })));

        if (purchaseOrder) {
          const values: FormValues = {
            supplierId: purchaseOrder.supplierId,
            orderDate: purchaseOrder.orderDate,
            expectedDelivery: toText(purchaseOrder.expectedDelivery),
            notes: toNotes(purchaseOrder.notes),
            items:
              purchaseOrder.items.length > 0
                ? purchaseOrder.items.map((item) => ({
                    consumableId: item.consumableId,
                    consumableName: item.consumableName,
                    unit: item.unit ?? "",
                    qty: String(item.qty),
                    unitPrice: String(item.unitPrice),
                    gstPercent: String(item.gstPercent ?? 0),
                  }))
                : [emptyItem],
          };
          setInitialValues(values);
          reset(values);
          return;
        }

        setInitialValues(defaultValues);
        reset(defaultValues);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load purchase order form",
        );
        navigateTo("/procedure-master/purchase-orders", { replace: true });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [id, navigateTo, reset]);

  // useWatch, not watch() + useMemo: watch returned the same array after a
  // price or GST edit, so the memo never re-ran and the total stayed at ₹0.
  const selectedItems = useWatch({ control, name: "items" }) ?? [];

  const itemTotals = selectedItems.map((item) => {
    const qty = Number(item?.qty) || 0;
    const unitPrice = Number(item?.unitPrice) || 0;
    const gstPercent = Number(item?.gstPercent) || 0;
    const subtotal = qty * unitPrice;
    return subtotal + (subtotal * gstPercent) / 100;
  });

  const totalAmount = itemTotals.reduce((sum, value) => sum + value, 0);

  const onSubmit = async (values: FormValues) => {
    const payload = {
      supplierId: values.supplierId,
      orderDate: values.orderDate,
      expectedDelivery: values.expectedDelivery || undefined,
      notes: values.notes || undefined,
      items: values.items.map((item) => ({
        consumableId: item.consumableId,
        qty: Number(item.qty),
        unitPrice: Number(item.unitPrice),
        gstPercent: Number(item.gstPercent) || 0,
      })),
    };

    try {
      if (isEditMode && id) {
        const updated = await procedureInventoryService.updatePurchaseOrder(id, payload);
        toast.success(`Purchase order "${updated.code}" updated`);
        navigateTo(`/procedure-master/purchase-orders/${updated.id}`, { replace: true });
        return;
      }

      const created = await procedureInventoryService.createPurchaseOrder(payload);
      toast.success(`Purchase order "${created.code}" created`);
      navigateTo(`/procedure-master/purchase-orders/${created.id}`, { replace: true });
    } catch (error) {
      const message = mapProcedureInventoryServerError(
        error,
        ["supplierId", "orderDate", "expectedDelivery", "items"],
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
        title={isEditMode ? "Edit Purchase Order" : "Create Purchase Order"}
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          {
            label: "Purchase Orders",
            onClick: () => navigateTo("/procedure-master/purchase-orders"),
          },
          { label: isEditMode ? "Edit" : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: () => reset(initialValues),
            variant: "outline",
          },
          {
            label: isEditMode ? "Save Changes" : "Create PO",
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
            title="Supplier & Dates"
            description="Supplier, order date, delivery target, and internal note."
          >
            {errors.root?.message ? (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900/60 dark:bg-red-950/30">
                {errors.root.message}
              </p>
            ) : null}
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Supplier <span className="text-red-500">*</span>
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
                        <SelectItem value={NONE_OPTION}>Select supplier</SelectItem>
                        {suppliers.map((item) => (
                          <SelectItem key={item.id} value={item.id}>
                            {item.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {errors.supplierId?.message ? (
                  <p className="mt-1 text-xs text-red-500">{errors.supplierId.message}</p>
                ) : null}
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Order Date <span className="text-red-500">*</span>
                </Label>
                <Input type="date" {...register("orderDate")} />
                {errors.orderDate?.message ? (
                  <p className="mt-1 text-xs text-red-500">{errors.orderDate.message}</p>
                ) : null}
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Expected Delivery</Label>
                <Input type="date" {...register("expectedDelivery")} />
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Notes</Label>
                <Textarea {...register("notes")} rows={3} />
              </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Items"
            description="Consumables, quantities, price, and tax for this order."
          >
            <div className="space-y-3">
              {fields.map((field, index) => (
                <div
                  key={field.id}
                  className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3"
                >
                  <div className="grid md:grid-cols-[1.4fr_0.6fr_0.8fr_0.7fr_auto] gap-3 items-start">
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Consumable <span className="text-red-500">*</span>
                      </Label>
                      <Controller
                        control={control}
                        name={`items.${index}.consumableId`}
                        render={({ field: itemField }) => (
                          <MaterialSearchInput
                            value={watch(`items.${index}.consumableName`) || ""}
                            onChange={(nextValue) => {
                              itemField.onChange("");
                              setValue(`items.${index}.consumableName`, nextValue, {
                                shouldDirty: true,
                                shouldValidate: true,
                              });
                              setValue(`items.${index}.unitPrice`, "0", {
                                shouldDirty: true,
                                shouldValidate: true,
                              });
                              setValue(`items.${index}.unit`, "");
                            }}
                            onSelect={(selected) => {
                              itemField.onChange(selected.id ?? "");
                              setValue(
                                `items.${index}.consumableName`,
                                selected.name,
                                { shouldDirty: true, shouldValidate: true },
                              );
                              setValue(
                                `items.${index}.unitPrice`,
                                String(selected.unitCost),
                                { shouldDirty: true, shouldValidate: true },
                              );
                              setValue(`items.${index}.unit`, selected.unit ?? "");
                            }}
                            loadSuggestions={async (query) => {
                              const suggestions =
                                await procedureInventoryService.lookupConsumables(
                                  query,
                                  10,
                                );
                              return suggestions.map((item) => ({
                                id:
                                  typeof item.consumableId === "string"
                                    ? item.consumableId
                                    : undefined,
                                name: item.name,
                                category: item.category,
                                unit: item.unit,
                                unitCost: item.unitCost,
                              }));
                            }}
                            requireSelection
                            selectedId={itemField.value}
                            placeholder="Search consumable..."
                          />
                        )}
                      />
                      {errors.items?.[index]?.consumableId?.message ? (
                        <p className="mt-1 text-xs text-red-500">
                          {errors.items[index]?.consumableId?.message}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Qty</Label>
                      <div className="relative">
                        <Input
                          type="number"
                          min="1"
                          step="1"
                          inputMode="numeric"
                          className={selectedItems[index]?.unit ? "pr-14" : undefined}
                          aria-invalid={Boolean(errors.items?.[index]?.qty)}
                          {...register(`items.${index}.qty`)}
                        />
                        {selectedItems[index]?.unit ? (
                          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-500 dark:text-zinc-400">
                            {selectedItems[index]?.unit}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        {selectedItems[index]?.unit
                          ? `Price per ${selectedItems[index]?.unit}`
                          : "Unit Price"}
                      </Label>
                      <Input type="number" min="0" {...register(`items.${index}.unitPrice`)} />
                    </div>
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">GST</Label>
                      {/* From General Settings → GST & Taxes (04-11-2026). */}
                      <TaxRateSelect
                        rates={taxRates}
                        ariaLabel={`GST for line ${index + 1}`}
                        value={
                          taxRateForMaster(taxRates, {
                            gstPercent: watch(`items.${index}.gstPercent`) || "0",
                          })?.id ?? null
                        }
                        onPick={(rate) =>
                          setValue(
                            `items.${index}.gstPercent`,
                            taxTermsOf(rate).gstPercent,
                            { shouldDirty: true, shouldValidate: true },
                          )
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-7 h-9 w-9 p-0 text-red-600 hover:text-red-700"
                      onClick={() => remove(index)}
                      disabled={fields.length === 1}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  {errors.items?.[index] ? (
                    <p className="mt-2 text-xs text-red-500">
                      {errors.items[index]?.consumableId?.message ||
                        errors.items[index]?.qty?.message ||
                        errors.items[index]?.unitPrice?.message}
                    </p>
                  ) : null}
                </div>
              ))}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append({ ...emptyItem })}
                >
                  <Plus className="w-3.5 h-3.5 mr-1.5" /> Add Item
                </Button>
                <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
                  Total:{" "}
                  {new Intl.NumberFormat("en-IN", {
                    style: "currency",
                    currency: "INR",
                    currencyDisplay: "narrowSymbol",
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 0,
                  }).format(totalAmount)}
                </div>
              </div>
            </div>
          </InventoryFormSection>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
    </>
  );
}
