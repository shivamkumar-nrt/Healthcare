"use client";

// @ts-nocheck
import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Save, RotateCcw } from "lucide-react";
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
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
} from "@/services/pharmacy.service";
import {
  emptySupplierFormValues,
  supplierFormSchema,
  type SupplierFormValues,
} from "@/components/tenant/features/pharmacy/supplier-form.validation";

export function AddSupplierPage() {
  const { id } = useParams();
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canStock = can("pharmacy.inventory", "stock");

  const isEditing = !!id;
  const [initialFormValues, setInitialFormValues] = useState({
    ...emptySupplierFormValues,
  });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    control,
    formState: { errors },
  } = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierFormSchema),
    defaultValues: emptySupplierFormValues,
  });

  useEffect(() => {
    const loadSupplier = async () => {
      if (!isEditing || typeof id !== "string") {
        setInitialFormValues({ ...emptySupplierFormValues });
        reset(emptySupplierFormValues);
        return;
      }

      try {
        const response = await pharmacyService.getSupplierById(id);
        const values = {
          name: response.name || "",
          contactPerson: response.contactPerson || "",
          phone: response.phone || "",
          email: response.email || "",
          address: response.address || "",
          gstin: response.gstin || "",
          drugLicense: response.drugLicense || "",
          drugLicenseValidUpto: response.drugLicenseValidUpto || "",
          paymentTerms: response.paymentTerms || "Net 30",
          status: response.status || "Active",
        };
        setInitialFormValues(values);
        reset(values);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load supplier");
      }
    };

    void loadSupplier();
  }, [id, isEditing, reset]);

  const handleReset = () => {
    reset(isEditing ? initialFormValues : emptySupplierFormValues);
  };

  const handleSave = async (values: SupplierFormValues) => {
    try {
      const payload = {
        name: values.name.trim(),
        contactPerson: values.contactPerson.trim(),
        phone: values.phone.trim(),
        email: values.email.trim(),
        address: values.address?.trim() || undefined,
        gstin: values.gstin?.trim() || undefined,
        drugLicense: values.drugLicense?.trim() || undefined,
        // Sent as null rather than dropped, so clearing the box actually
        // clears the date instead of silently keeping the old one.
        drugLicenseValidUpto: values.drugLicenseValidUpto?.trim() || null,
        paymentTerms: values.paymentTerms,
        status: values.status,
        isActive: values.status === "Active",
      };

      if (isEditing && typeof id === "string") {
        await pharmacyService.updateSupplier(id, payload);
        toast.success("Supplier updated successfully!");
      } else {
        await pharmacyService.createSupplier(payload);
        toast.success("Supplier added successfully!");
      }

      navigateTo("/pharmacy/suppliers");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save supplier";
      const lowered = message.toLowerCase();
      if (lowered.includes("email")) {
        setError("email", { type: "server", message });
      } else if (lowered.includes("phone")) {
        setError("phone", { type: "server", message });
      } else if (lowered.includes("gstin")) {
        setError("gstin", { type: "server", message });
      } else {
        toast.error(message);
        return;
      }
      toast.error("Please fix the highlighted field and try again");
    }
  };

  return (
    <>
      <PageHeader
        title={isEditing ? "Edit Supplier" : "Add Supplier"}
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Suppliers", onClick: () => navigateTo("/pharmacy/suppliers") },
          { label: isEditing ? "Edit" : "Add New" },
        ]}
        actions={[
          { label: "Reset", icon: RotateCcw, onClick: handleReset, variant: "outline" as const },
          ...(canStock
            ? [
                {
                  label: isEditing ? "Update Supplier" : "Save Supplier",
                  icon: Save,
                  onClick: handleSubmit(handleSave),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          {/* Company Information */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Company Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Supplier company name, status, and primary contact details.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Supplier Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    {...register("name")}
                    placeholder="e.g., MedPharma Distributors"
                  />
                  {errors.name?.message ? (
                    <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>
                  ) : null}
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
                          <SelectItem value="Active">Active</SelectItem>
                          <SelectItem value="Inactive">Inactive</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Contact Person <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    {...register("contactPerson")}
                    placeholder="e.g., Rajesh Kumar"
                  />
                  {errors.contactPerson?.message ? (
                    <p className="mt-1 text-xs text-red-500">{errors.contactPerson.message}</p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Phone Number <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    {...register("phone")}
                    placeholder="e.g., +91 98765 11111"
                  />
                  {errors.phone?.message ? (
                    <p className="mt-1 text-xs text-red-500">{errors.phone.message}</p>
                  ) : null}
                </div>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Email Address <span className="text-red-500">*</span>
                </Label>
                <Input
                  type="email"
                  {...register("email")}
                  placeholder="e.g., contact@medpharma.in"
                />
                {errors.email?.message ? (
                  <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>
                ) : null}
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Address
                </Label>
                <Textarea
                  {...register("address")}
                  placeholder="Full address with city and pin code"
                  rows={2}
                  className="resize-none"
                />
                {errors.address?.message ? (
                  <p className="mt-1 text-xs text-red-500">{errors.address.message}</p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          {/* Legal & Business Details */}
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                Legal & Business
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                GSTIN, drug license number, and payment terms.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    GSTIN
                  </Label>
                  <Input
                    {...register("gstin")}
                    placeholder="e.g., 29AABCM1234D1Z1"
                  />
                  {errors.gstin?.message ? (
                    <p className="mt-1 text-xs text-red-500">{errors.gstin.message}</p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Drug License No.
                  </Label>
                  <Input
                    {...register("drugLicense")}
                    placeholder="e.g., KA/BNG/20-A/2022/1234"
                  />
                  {errors.drugLicense?.message ? (
                    <p className="mt-1 text-xs text-red-500">{errors.drugLicense.message}</p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Licence valid up to
                  </Label>
                  <Input type="date" {...register("drugLicenseValidUpto")} />
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    {/* The number stays readable after the licence stops being
                        one, which is why the date is asked for separately. */}
                    Leave blank if you have not been given it. Deliveries warn
                    once this date has passed.
                  </p>
                  {errors.drugLicenseValidUpto?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.drugLicenseValidUpto.message}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Payment Terms
                  </Label>
                  <Controller
                    control={control}
                    name="paymentTerms"
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="COD">Cash on Delivery</SelectItem>
                          <SelectItem value="Net 7">Net 7</SelectItem>
                          <SelectItem value="Net 15">Net 15</SelectItem>
                          <SelectItem value="Net 30">Net 30</SelectItem>
                          <SelectItem value="Net 45">Net 45</SelectItem>
                          <SelectItem value="Net 60">Net 60</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.paymentTerms?.message ? (
                    <p className="mt-1 text-xs text-red-500">{errors.paymentTerms.message}</p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}




