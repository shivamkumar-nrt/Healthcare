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
import { procedureInventoryService } from "@/services/procedure-inventory.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import {
  InventoryFormSection,
  mapProcedureInventoryServerError,
} from "./procedure-inventory-ui";
import { isValidSupplierPhone } from "./procedure-inventory-validation";

const schema = z.object({
  code: z.string().trim().optional().or(z.literal("")),
  name: z.string().trim().min(2, "Name is required"),
  contactPerson: z.string().trim().optional().or(z.literal("")),
  phone: z
    .string()
    .trim()
    .refine((value) => value === "" || isValidSupplierPhone(value), {
      message: "Enter a valid 10-digit phone number (digits only)",
    }),
  email: z
    .string()
    .trim()
    .refine((value) => value === "" || z.email().safeParse(value).success, {
      message: "Enter a valid email address",
    }),
  address: z.string().trim().optional().or(z.literal("")),
  gstin: z.string().trim().optional().or(z.literal("")),
  licenseNumber: z.string().trim().optional().or(z.literal("")),
  paymentTerms: z.string().trim().optional().or(z.literal("")),
  status: z.enum(["Active", "Inactive"]),
  isActive: z.boolean(),
});

type FormValues = z.infer<typeof schema>;

const defaultValues: FormValues = {
  code: "",
  name: "",
  contactPerson: "",
  phone: "",
  email: "",
  address: "",
  gstin: "",
  licenseNumber: "",
  paymentTerms: "",
  status: "Active",
  isActive: true,
};

function toText(value: unknown) {
  return typeof value === "string" ? value : "";
}

export function AddProcedureInventorySupplierPage({ id }: { id?: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const isEditMode = Boolean(id);
  const [loading, setLoading] = useState(Boolean(id));
  const { register, handleSubmit, reset, setError, control, formState: { errors, isSubmitting } } =
    useForm<FormValues>({
      resolver: zodResolver(schema),
      defaultValues,
    });

  useEffect(() => {
    if (!id) {
      return;
    }
    const load = async () => {
      try {
        const supplier = await procedureInventoryService.getSupplierById(id);
        reset({
          code: supplier.code,
          name: supplier.name,
          contactPerson: toText(supplier.contactPerson),
          phone: toText(supplier.phone),
          email: toText(supplier.email),
          address: toText(supplier.address),
          gstin: toText(supplier.gstin),
          licenseNumber: toText(supplier.licenseNumber),
          paymentTerms: toText(supplier.paymentTerms),
          status: supplier.status,
          isActive: supplier.isActive,
        });
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load supplier",
        );
        navigateTo("/procedure-master/suppliers", { replace: true });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [id, navigateTo, reset]);

  const onSubmit = async (formValues: FormValues) => {
    // Status is the visible control; keep the active flag (which decides
    // whether the supplier is offered on consumables and POs) in step with it.
    const values = {
      ...formValues,
      isActive: formValues.status === "Active",
    };
    try {
      if (isEditMode && id) {
        const updated = await procedureInventoryService.updateSupplier(id, values);
        toast.success(`Supplier "${updated.name}" updated`);
        navigateTo(`/procedure-master/suppliers/${updated.id}`, { replace: true });
        return;
      }
      const created = await procedureInventoryService.createSupplier(values);
      toast.success(`Supplier "${created.name}" created`);
      navigateTo(`/procedure-master/suppliers/${created.id}`, { replace: true });
    } catch (error) {
      const message = mapProcedureInventoryServerError(
        error,
        ["code", "name", "contactPerson", "phone", "email", "gstin", "licenseNumber"],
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
        title={isEditMode ? "Edit Supplier" : "Add Supplier"}
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          { label: "Suppliers", onClick: () => navigateTo("/procedure-master/suppliers") },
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
            label: isEditMode ? "Save Changes" : "Create Supplier",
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
            title="Business Information"
            description="Supplier identity, code, and operating status."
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
                {errors.name?.message ? (
                  <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
                ) : null}
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Code</Label>
                <Input {...register("code")} />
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
                        <SelectItem value="Active">Active</SelectItem>
                        <SelectItem value="Inactive">Inactive</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Contact"
            description="Primary contact details shown in supplier and purchase order views."
          >
            <div className="grid md:grid-cols-2 gap-4">
              {[
                ["contactPerson", "Contact Person"],
                ["phone", "Phone"],
                ["email", "Email"],
              ].map(([field, label]) => (
                <div key={field}>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">{label}</Label>
                  <Input {...register(field as keyof FormValues)} />
                  {errors[field as keyof FormValues]?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {String(errors[field as keyof FormValues]?.message)}
                    </p>
                  ) : null}
                </div>
              ))}
              <div className="md:col-span-2">
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Address</Label>
                <Textarea {...register("address")} rows={3} />
              </div>
            </div>
          </InventoryFormSection>

          <InventoryFormSection
            title="Compliance & Terms"
            description="Tax, license, and payment references used during procurement."
          >
            <div className="grid md:grid-cols-2 gap-4">
              {[
                ["gstin", "GSTIN"],
                ["licenseNumber", "License Number"],
                ["paymentTerms", "Payment Terms"],
              ].map(([field, label]) => (
                <div key={field}>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">{label}</Label>
                  <Input {...register(field as keyof FormValues)} />
                  {errors[field as keyof FormValues]?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {String(errors[field as keyof FormValues]?.message)}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </InventoryFormSection>
          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
    </>
  );
}
