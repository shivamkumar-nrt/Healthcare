"use client";

import { useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { ArrowLeft, Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { Checkbox } from "@/components/ui/checkbox";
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
import { branchesService, type BranchItem } from "@/services/branches.service";
import { pharmacyService } from "@/services/pharmacy.service";
import {
  emptyPharmacyWarehouseValues,
  mapWarehouseServerError,
  pharmacyWarehouseSchema,
  type PharmacyWarehouseFormValues,
} from "./pharmacy-warehouse.validation";

type WarehouseFormPageProps = {
  warehouseId?: string;
};

export function WarehouseFormPage({ warehouseId }: WarehouseFormPageProps) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canManage = can("pharmacy", "multi-location");
  const isEditMode = Boolean(warehouseId);
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState("Warehouse");
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const activeBranches = useMemo(
    () => branches.filter((branch) => branch.isActive),
    [branches],
  );

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PharmacyWarehouseFormValues>({
    resolver: zodResolver(pharmacyWarehouseSchema),
    defaultValues: emptyPharmacyWarehouseValues,
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const branchResponse = await branchesService.listBranches(
          {},
          { page: 1, pageSize: 500 },
        );
        setBranches(branchResponse.data);
        if (warehouseId) {
          const warehouse = await pharmacyService.getWarehouseById(warehouseId);
          setLabel(warehouse.name);
          reset({
            name: warehouse.name,
            code: warehouse.code,
            description: warehouse.description ?? "",
            branchId: warehouse.branchId ?? "",
            contactPerson: warehouse.contactPerson ?? "",
            phone: warehouse.phone ?? "",
            email: warehouse.email ?? "",
            managerName: warehouse.managerName ?? "",
            managerEmail: warehouse.managerEmail ?? "",
            managerPhone: warehouse.managerPhone ?? "",
            isActive: warehouse.isActive,
            isDefault: warehouse.isDefault,
          });
        } else {
          reset(emptyPharmacyWarehouseValues);
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load warehouse",
        );
        navigateTo("/pharmacy/warehouses", { replace: true });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [navigateTo, reset, warehouseId]);

  const onSubmit = async (values: PharmacyWarehouseFormValues) => {
    try {
      const payload = {
        ...values,
        code: values.code || undefined,
        description: values.description || undefined,
        // Empty means a central godown.
        branchId: values.branchId || null,
        contactPerson: values.contactPerson || undefined,
        phone: values.phone || undefined,
        email: values.email || undefined,
        managerName: values.managerName || undefined,
        managerEmail: values.managerEmail || undefined,
        managerPhone: values.managerPhone || undefined,
      };
      const saved = warehouseId
        ? await pharmacyService.updateWarehouse(warehouseId, payload)
        : await pharmacyService.createWarehouse(payload);
      toast.success(`Warehouse "${saved.name}" saved`);
      navigateTo(`/pharmacy/warehouses/${saved.id}`, { replace: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save warehouse";
      if (!mapWarehouseServerError(message, setError)) {
        toast.error(message);
      } else {
        toast.error("Please fix the highlighted field and try again");
      }
    }
  };

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--brand-primary)]" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit Warehouse" : "Add Warehouse"}
        breadcrumbs={[
          { label: "Pharmacy" },
          {
            label: "Warehouses",
            onClick: () => navigateTo("/pharmacy/warehouses"),
          },
          ...(isEditMode ? [{ label }] : []),
          { label: isEditMode ? "Edit" : "Add" },
        ]}
        actions={[
          {
            label: "Cancel",
            icon: ArrowLeft,
            onClick: () =>
              navigateTo(
                warehouseId
                  ? `/pharmacy/warehouses/${warehouseId}`
                  : "/pharmacy/warehouses",
              ),
            variant: "outline" as const,
          },
          ...(canManage
            ? [
                {
                  label: isSubmitting ? "Saving..." : "Save Warehouse",
                  icon: Save,
                  onClick: handleSubmit(onSubmit),
                  variant: "primary" as const,
                  disabled: isSubmitting,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black"
        >
          <div className="grid items-start gap-4 px-4 py-4 md:grid-cols-[280px_1fr] md:gap-8 md:px-6 md:py-6">
            <div>
              <h3
                className="mb-1 text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Warehouse Identity
              </h3>
              <p className="text-xs leading-relaxed text-gray-600 dark:text-zinc-400">
                Basic warehouse details and operational status.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Name <span className="text-red-500">*</span>
                </Label>
                <Input
                  {...register("name")}
                  placeholder="e.g., Central Warehouse"
                />
                {errors.name?.message ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.name.message}
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Code
                </Label>
                <Input {...register("code")} placeholder="e.g., WH-CENTRAL" />
                {errors.code?.message ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.code.message}
                  </p>
                ) : null}
              </div>
              <div className="md:col-span-2">
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Description
                </Label>
                <Textarea
                  {...register("description")}
                  rows={3}
                  placeholder="Storage notes or internal description"
                  className="resize-none"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Branch
                </Label>
                <Controller
                  control={control}
                  name="branchId"
                  render={({ field }) => (
                    <Select
                      value={field.value || "central"}
                      onValueChange={(value) =>
                        field.onChange(value === "central" ? "" : value)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Central godown" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="central">
                          Central (no branch)
                        </SelectItem>
                        {activeBranches.map((branch) => (
                          <SelectItem key={branch.id} value={branch.id}>
                            {branch.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                  A branch godown counts in that branch&apos;s stock and
                  reports; a central one serves every branch.
                </p>
                {errors.branchId?.message ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.branchId.message}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-6 md:col-span-2">
                <Controller
                  control={control}
                  name="isActive"
                  render={({ field }) => (
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-900 dark:text-white">
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={(checked) =>
                          field.onChange(Boolean(checked))
                        }
                      />
                      Active
                    </label>
                  )}
                />
                <Controller
                  control={control}
                  name="isDefault"
                  render={({ field }) => (
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-900 dark:text-white">
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={(checked) =>
                          field.onChange(Boolean(checked))
                        }
                      />
                      Default warehouse
                    </label>
                  )}
                />
              </div>
            </div>
          </div>

          <div className="grid items-start gap-4 border-t border-gray-200 px-4 py-4 dark:border-zinc-800 md:grid-cols-[280px_1fr] md:gap-8 md:px-6 md:py-6">
            <div>
              <h3
                className="mb-1 text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Contact
              </h3>
              <p className="text-xs leading-relaxed text-gray-600 dark:text-zinc-400">
                Warehouse and manager contact details.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Contact Person
                </Label>
                <Input
                  {...register("contactPerson")}
                  placeholder="Primary warehouse contact"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Phone
                </Label>
                <Input {...register("phone")} placeholder="Phone number" />
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Email
                </Label>
                <Input
                  {...register("email")}
                  type="email"
                  placeholder="Email address"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Manager Name
                </Label>
                <Input
                  {...register("managerName")}
                  placeholder="Manager name"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Manager Email
                </Label>
                <Input
                  {...register("managerEmail")}
                  type="email"
                  placeholder="Manager email"
                />
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Manager Phone
                </Label>
                <Input
                  {...register("managerPhone")}
                  placeholder="Manager phone"
                />
              </div>
            </div>
          </div>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
    </>
  );
}
