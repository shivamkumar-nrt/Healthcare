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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { departmentsService } from "@/services/departments.service";
import { branchesService } from "@/services/branches.service";
import { procedureInventoryService } from "@/services/procedure-inventory.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import {
  InventoryFormSection,
  mapProcedureInventoryServerError,
} from "./procedure-inventory-ui";

const schema = z.object({
  code: z.string().trim().optional().or(z.literal("")),
  name: z.string().trim().min(2, "Name is required"),
  category: z.string().trim().min(2, "Category is required"),
  departmentId: z.string().trim().optional().or(z.literal("")),
  branchId: z.string().trim().optional().or(z.literal("")),
  locationLabel: z.string().trim().optional().or(z.literal("")),
  manufacturer: z.string().trim().optional().or(z.literal("")),
  modelNumber: z.string().trim().optional().or(z.literal("")),
  serialNumber: z.string().trim().optional().or(z.literal("")),
  supplierId: z.string().trim().optional().or(z.literal("")),
  purchaseDate: z.string().trim().optional().or(z.literal("")),
  warrantyExpiryDate: z.string().trim().optional().or(z.literal("")),
  status: z.enum(["Available", "In Use", "Under Maintenance", "Retired"]),
  maintenanceNotes: z.string().trim().optional().or(z.literal("")),
  isActive: z.boolean(),
});

type FormValues = z.infer<typeof schema>;

const defaultValues: FormValues = {
  code: "",
  name: "",
  category: "",
  departmentId: "",
  branchId: "",
  locationLabel: "",
  manufacturer: "",
  modelNumber: "",
  serialNumber: "",
  supplierId: "",
  purchaseDate: "",
  warrantyExpiryDate: "",
  status: "Available",
  maintenanceNotes: "",
  isActive: true,
};

const NONE_OPTION = "__none__";

function toText(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function AddProcedureEquipmentPage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const isEditMode = Boolean(id);
  const [loading, setLoading] = useState(true);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);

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
        const [departmentResponse, branchResponse, supplierResponse, equipment] =
          await Promise.all([
            departmentsService.getDepartmentOptions(),
            branchesService.getBranchOptions(),
            procedureInventoryService.listSupplierOptions(),
            id ? procedureInventoryService.getEquipmentById(id) : Promise.resolve(null),
          ]);

        setDepartments(
          departmentResponse.map((item) => ({ id: item.id, name: item.name })),
        );
        setBranches(
          branchResponse.map((item) => ({ id: item.id, name: item.name })),
        );
        setSuppliers(supplierResponse.map((item) => ({ id: item.id, name: item.name })));

        if (equipment) {
          reset({
            code: equipment.code,
            name: equipment.name,
            category: equipment.category,
            departmentId: toText(equipment.departmentId),
            branchId: toText(equipment.branchId),
            locationLabel: toText(equipment.locationLabel),
            manufacturer: toText(equipment.manufacturer),
            modelNumber: toText(equipment.modelNumber),
            serialNumber: toText(equipment.serialNumber),
            supplierId: toText(equipment.supplierId),
            purchaseDate: toText(equipment.purchaseDate),
            warrantyExpiryDate: toText(equipment.warrantyExpiryDate),
            status: equipment.status,
            maintenanceNotes: toText(equipment.maintenanceNotes),
            isActive: equipment.isActive,
          });
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load equipment form",
        );
        navigateTo("/procedure-master/equipment", { replace: true });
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
      departmentId: values.departmentId || undefined,
      branchId: values.branchId || undefined,
      locationLabel: values.locationLabel || undefined,
      manufacturer: values.manufacturer || undefined,
      modelNumber: values.modelNumber || undefined,
      serialNumber: values.serialNumber || undefined,
      supplierId: values.supplierId || undefined,
      purchaseDate: values.purchaseDate || undefined,
      warrantyExpiryDate: values.warrantyExpiryDate || undefined,
      status: values.status,
      maintenanceNotes: values.maintenanceNotes || undefined,
      isActive: values.isActive,
    };

    try {
      if (isEditMode && id) {
        const updated = await procedureInventoryService.updateEquipment(id, payload);
        toast.success(`Equipment "${updated.name}" updated`);
        navigateTo(`/procedure-master/equipment/${updated.id}`, { replace: true });
        return;
      }

      const created = await procedureInventoryService.createEquipment(payload);
      toast.success(`Equipment "${created.name}" created`);
      navigateTo(`/procedure-master/equipment/${created.id}`, { replace: true });
    } catch (error) {
      const message = mapProcedureInventoryServerError(
        error,
        [
          "code",
          "name",
          "category",
          "departmentId",
          "branchId",
          "serialNumber",
          "supplierId",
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
        title={isEditMode ? "Edit Equipment" : "Add Equipment"}
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          { label: "Equipment", onClick: () => navigateTo("/procedure-master/equipment") },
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
            label: isEditMode ? "Save Changes" : "Create Equipment",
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
            description="Equipment identity, code, category, and current availability."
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
                <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
              )}
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Code</Label>
              <Input {...register("code")} />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                Category <span className="text-red-500">*</span>
              </Label>
              <Input {...register("category")} />
              {errors.category?.message && (
                <p className="mt-1 text-xs text-red-500">{errors.category.message}</p>
              )}
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Status</Label>
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Available">Available</SelectItem>
                      <SelectItem value="In Use">In Use</SelectItem>
                      <SelectItem value="Under Maintenance">
                        Under Maintenance
                      </SelectItem>
                      <SelectItem value="Retired">Retired</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Assignment"
            description="Where this equipment is used and who supplies it."
          >
            <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Department</Label>
              <Controller
                control={control}
                name="departmentId"
                render={({ field }) => (
                  <Select
                    value={field.value || NONE_OPTION}
                    onValueChange={(value) =>
                      field.onChange(value === NONE_OPTION ? "" : value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select department" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_OPTION}>None</SelectItem>
                      {departments.map((item) => (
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
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Branch</Label>
              <Controller
                control={control}
                name="branchId"
                render={({ field }) => (
                  <Select
                    value={field.value || NONE_OPTION}
                    onValueChange={(value) =>
                      field.onChange(value === NONE_OPTION ? "" : value)
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select branch" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_OPTION}>None</SelectItem>
                      {branches.map((item) => (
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
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Supplier</Label>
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
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Location</Label>
              <Input {...register("locationLabel")} />
            </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Purchase & Warranty"
            description="Manufacturer, serial, purchase, and warranty reference data."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Manufacturer</Label>
              <Input {...register("manufacturer")} />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Model Number</Label>
              <Input {...register("modelNumber")} />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Serial Number</Label>
              <Input {...register("serialNumber")} />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Purchase Date</Label>
              <Input type="date" {...register("purchaseDate")} />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Warranty Expiry</Label>
              <Input type="date" {...register("warrantyExpiryDate")} />
            </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Maintenance"
            description="Notes visible to teams reviewing equipment readiness."
          >
            <div className="md:col-span-2">
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Maintenance Notes</Label>
              <Textarea {...register("maintenanceNotes")} rows={4} />
            </div>
          </InventoryFormSection>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
    </>
  );
}
