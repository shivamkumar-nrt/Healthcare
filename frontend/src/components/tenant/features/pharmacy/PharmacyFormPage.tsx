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
import {
  pharmacyService,
  type PharmacyLocation,
  type PharmacyWarehouseOption,
} from "@/services/pharmacy.service";
import { useStockSupplyMode } from "./use-stock-supply-mode";
import {
  emptyPharmacyLocationValues,
  mapPharmacyServerError,
  pharmacyLocationSchema,
  toStockModePayload,
  toSupplierValue,
  type PharmacyLocationFormValues,
} from "./pharmacy-location.validation";


type PharmacyFormPageProps = {
  pharmacyId?: string;
};

export function PharmacyFormPage({ pharmacyId }: PharmacyFormPageProps) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canManage = can("pharmacy", "multi-location");
  const isEditMode = Boolean(pharmacyId);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [warehouses, setWarehouses] = useState<PharmacyWarehouseOption[]>([]);
  const [hubs, setHubs] = useState<PharmacyLocation[]>([]);
  // How stock reaches this pharmacy follows the clinic's warehouse setting.
  const { mode: supplyMode, hubPharmacyId } = useStockSupplyMode();
  const hubName =
    hubs.find((item) => item.id === hubPharmacyId)?.name ?? "the hub";
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState("Pharmacy");

  const clinicBranches = useMemo(
    () =>
      branches.filter(
        (branch) =>
          branch.isActive &&
          (branch.type === "clinic" || branch.type === "branch"),
      ),
    [branches],
  );
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<PharmacyLocationFormValues>({
    resolver: zodResolver(pharmacyLocationSchema),
    defaultValues: emptyPharmacyLocationValues,
  });
  const selectedBranchId = watch("branchId");

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [branchResponse, warehouseOptions, pharmacies] =
          await Promise.all([
            branchesService.listBranches({}, { page: 1, pageSize: 500 }),
            pharmacyService.listWarehouseOptions(),
            pharmacyService.listPharmacies(),
          ]);
        setBranches(branchResponse.data);
        setWarehouses(warehouseOptions);
        setHubs(pharmacies.filter((item) => item.stockMode === "hub"));
        if (pharmacyId) {
          const pharmacy = await pharmacyService.getPharmacyById(pharmacyId);
          setLabel(pharmacy.name);
          reset({
            name: pharmacy.name,
            code: pharmacy.code,
            description: pharmacy.description ?? "",
            branchId: pharmacy.branchId,
            stockMode: pharmacy.stockMode ?? "fed",
            supplier: toSupplierValue(pharmacy),
            allowDirectPurchase: pharmacy.allowDirectPurchase ?? false,
            contactPerson: pharmacy.contactPerson ?? "",
            phone: pharmacy.phone ?? "",
            email: pharmacy.email ?? "",
            managerName: pharmacy.managerName ?? "",
            managerEmail: pharmacy.managerEmail ?? "",
            managerPhone: pharmacy.managerPhone ?? "",
            isActive: pharmacy.isActive,
            isDefault: pharmacy.isDefault,
          });
        } else {
          reset(emptyPharmacyLocationValues);
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load pharmacy",
        );
        navigateTo("/pharmacy/pharmacies", { replace: true });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [navigateTo, pharmacyId, reset]);

  useEffect(() => {
    if (isEditMode || loading || selectedBranchId || !activeBranch?.id) {
      return;
    }

    const activeBranchCandidate = clinicBranches.find(
      (branch) => branch.id === activeBranch.id,
    );

    if (activeBranchCandidate) {
      setValue("branchId", activeBranchCandidate.id, {
        shouldDirty: false,
        shouldTouch: false,
        shouldValidate: true,
      });
    }
  }, [
    activeBranch?.id,
    clinicBranches,
    isEditMode,
    loading,
    selectedBranchId,
    setValue,
  ]);

  useEffect(() => {
    if (!supplyMode || loading) return;
    setValue("stockMode", supplyMode === "godown" ? "fed" : "independent", {
      shouldValidate: false,
    });
    setValue("allowDirectPurchase", false);
    if (supplyMode !== "godown") {
      setValue("supplier", "");
    } else if (!watch("supplier")?.startsWith("warehouse:")) {
      const preferred =
        warehouses.find((item) => item.isDefault) ?? warehouses[0];
      setValue("supplier", preferred ? `warehouse:${preferred.id}` : "");
    }
  }, [supplyMode, loading, warehouses, setValue, watch]);

  const onSubmit = async (values: PharmacyLocationFormValues) => {
    try {
      const payload = {
        ...values,
        // The form's combined supplier value is sent as the two ids instead.
        supplier: undefined,
        ...toStockModePayload(values),
        code: values.code || undefined,
        description: values.description || undefined,
        contactPerson: values.contactPerson || undefined,
        phone: values.phone || undefined,
        email: values.email || undefined,
        managerName: values.managerName || undefined,
        managerEmail: values.managerEmail || undefined,
        managerPhone: values.managerPhone || undefined,
      };
      const saved = pharmacyId
        ? await pharmacyService.updatePharmacy(pharmacyId, payload)
        : await pharmacyService.createPharmacy(payload);
      toast.success(`Pharmacy "${saved.name}" saved`);
      navigateTo(`/pharmacy/pharmacies/${saved.id}`, { replace: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save pharmacy";
      if (!mapPharmacyServerError(message, setError)) {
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
        title={isEditMode ? "Edit Pharmacy" : "Add Pharmacy"}
        breadcrumbs={[
          { label: "Pharmacy" },
          {
            label: "Pharmacies",
            onClick: () => navigateTo("/pharmacy/pharmacies"),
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
                pharmacyId
                  ? `/pharmacy/pharmacies/${pharmacyId}`
                  : "/pharmacy/pharmacies",
              ),
            variant: "outline" as const,
          },
          ...(canManage
            ? [
                {
                  label: isSubmitting ? "Saving..." : "Save Pharmacy",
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
                Pharmacy Identity
              </h3>
              <p className="text-xs leading-relaxed text-gray-600 dark:text-zinc-400">
                Basic counter details and operational status.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Name <span className="text-red-500">*</span>
                </Label>
                <Input
                  {...register("name")}
                  placeholder="e.g., Main Pharmacy"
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
                <Input {...register("code")} placeholder="e.g., PH-MAIN" />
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
                  placeholder="Operational notes or internal description"
                  className="resize-none"
                />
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
                      Default pharmacy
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
                Location Mapping
              </h3>
              <p className="text-xs leading-relaxed text-gray-600 dark:text-zinc-400">
                Link this pharmacy to its branch. How it gets stock follows
                Warehouse management in POS Settings.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Clinic / Branch <span className="text-red-500">*</span>
                </Label>
                <Controller
                  control={control}
                  name="branchId"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select branch" />
                      </SelectTrigger>
                      <SelectContent>
                        {clinicBranches.map((branch) => (
                          <SelectItem key={branch.id} value={branch.id}>
                            {branch.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {errors.branchId?.message ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.branchId.message}
                  </p>
                ) : null}
              </div>
              {supplyMode === "godown" ? (
                <div>
                  <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                    Godown <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    control={control}
                    name="supplier"
                    render={({ field }) => (
                      <Select
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select godown" />
                        </SelectTrigger>
                        <SelectContent>
                          {warehouses.map((warehouse) => (
                            <SelectItem
                              key={warehouse.id}
                              value={`warehouse:${warehouse.id}`}
                            >
                              {warehouse.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    This pharmacy gets its stock from this godown.
                  </p>
                  {errors.supplier?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.supplier.message}
                    </p>
                  ) : null}
                </div>
              ) : (
                <div>
                  <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                    Stock source
                  </Label>
                  <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                    {supplyMode === "hub"
                      ? pharmacyId && pharmacyId === hubPharmacyId
                        ? "Master pharmacy (hub) — receives all stock"
                        : `Supplied by ${hubName} (hub)`
                      : supplyMode === "off"
                        ? "Receives its own stock"
                        : "…"}
                  </p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    Set by Warehouse management in POS Settings.
                  </p>
                </div>
              )}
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
                Counter and manager contact details.
              </p>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="mb-2 block text-xs font-medium text-gray-900 dark:text-white">
                  Contact Person
                </Label>
                <Input
                  {...register("contactPerson")}
                  placeholder="Primary counter contact"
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
