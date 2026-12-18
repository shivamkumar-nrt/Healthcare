"use client";

import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { ArrowLeft, Clock, Loader2, Mail, MapPin, Phone, Save } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { usersService } from "@/services/users.service";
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
import {
  branchesService,
  type BranchUsage,
} from "@/services/branches.service";
import {
  addressFormSchema,
  buildBranchPayload,
  emptyAddressFormValues,
  mapAddressToFormValues,
  mapApiValidationError,
  mapBranchToAddress,
  OPERATING_DAYS,
  type AddressFormValues,
} from "./addressData";
import { useTenantPhoneCurrency } from "@/hooks/use-tenant-phone-currency";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
  normalizeOptionalPhoneForApi,
} from "@/lib/phone-format";
import { isTenantAdminRoleName } from "@/lib/tenant-admin-role";
import { hasPermissionSlug } from "@/lib/tenant-permissions";

type BranchFormPageProps = {
  branchId?: string;
};

export function BranchFormPage({ branchId }: BranchFormPageProps) {
  const { user, permissionSlugs, permissionsLoading } = useAuth();
  const {
    isHeaderPinned,
    setIsHeaderPinned,
    navigateTo,
    refreshBranches,
  } =
    useTenantDashboardContext();
  const phoneCurrency = useTenantPhoneCurrency();
  const isEditMode = Boolean(branchId);
  const [loading, setLoading] = useState(isEditMode);
  const [branchLabel, setBranchLabel] = useState("Location");
  const [branchUsage, setBranchUsage] = useState<BranchUsage | null>(
    null,
  );
  const isTenantAdmin =
    user?.userType === "TENANT" && isTenantAdminRoleName(user.role?.name);
  const canCreateBranches =
    !permissionsLoading &&
    isTenantAdmin &&
    hasPermissionSlug(permissionSlugs, "tenant:branches:create");

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    getValues,
    watch,
    formState: { errors },
  } = useForm<AddressFormValues>({
    resolver: zodResolver(addressFormSchema),
    defaultValues: emptyAddressFormValues,
  });
  const phoneRegister = register("phone", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(event.target.value, phoneCurrency);
    },
  });
  const managerPhoneRegister = register("managerPhone", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(event.target.value, phoneCurrency);
    },
  });

  /*
   * The manager is one of the clinic's own people.
   *
   * Nothing links a branch to a user row — the record keeps a name, an email
   * and a phone — so the pick is resolved here and those three fields are
   * written from the staff member chosen. That keeps the stored shape exactly
   * as it was while removing the part that was guesswork: a manager typed by
   * hand could be anyone, spelled any way, and matched no one.
   */
  const [managerOptions, setManagerOptions] = useState<
    Array<{ id: string; fullName: string; email: string; phone: string }>
  >([]);
  const [managersLoading, setManagersLoading] = useState(true);
  const [selectedManagerId, setSelectedManagerId] = useState("");

  useEffect(() => {
    let cancelled = false;

    const loadManagers = async () => {
      try {
        const response = await usersService.getUsers(
          { status: "active" },
          { page: 1, pageSize: 200 },
          { field: "profile.firstName", direction: "ASC" },
        );
        if (cancelled) return;
        setManagerOptions(
          (response.data ?? [])
            .map((row) => {
              // The list carries the name in two halves on the profile; the
              // email is the only part guaranteed to be there.
              const name = [row.profile?.firstName, row.profile?.lastName]
                .filter(Boolean)
                .join(" ")
                .trim();
              return {
                id: row.id,
                fullName: name || row.email,
                email: row.email ?? "",
                phone: row.profile?.phoneNumber ?? "",
              };
            })
            .filter((option) => option.email),
        );
      } catch {
        // A branch is still savable without a manager, so a failure here is
        // an empty picker rather than a blocked form.
        if (!cancelled) setManagerOptions([]);
      } finally {
        if (!cancelled) setManagersLoading(false);
      }
    };

    void loadManagers();
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Re-selects the saved manager when an existing branch is opened.
   *
   * The record stores the email rather than a user id, so that is what the
   * list is matched on; a manager who has since left simply leaves the picker
   * empty rather than showing a name the clinic no longer employs.
   */
  useEffect(() => {
    if (managerOptions.length === 0) return;
    const savedEmail = getValues("managerEmail")?.trim().toLowerCase();
    if (!savedEmail) return;
    const match = managerOptions.find(
      (option) => option.email.toLowerCase() === savedEmail,
    );
    setSelectedManagerId(match?.id ?? "");
  }, [getValues, managerOptions]);

  const handleManagerSelected = (id: string) => {
    setSelectedManagerId(id);
    const picked = managerOptions.find((option) => option.id === id);
    if (!picked) return;
    setValue("manager", picked.fullName, { shouldDirty: true });
    setValue("managerEmail", picked.email, { shouldDirty: true });
    setValue("managerPhone", formatPhoneForInput(picked.phone, phoneCurrency), {
      shouldDirty: true,
    });
  };

  useEffect(() => {
    if (!isEditMode && !permissionsLoading && !canCreateBranches) {
      toast.error("You do not have permission to create branches");
      navigateTo("/branches/branches", { replace: true });
      return;
    }

    if (!branchId) {
      reset(emptyAddressFormValues);
      void branchesService
        .getBranchUsage()
        .then(setBranchUsage)
        .catch(() => setBranchUsage(null));
      return;
    }

    const loadBranch = async () => {
      try {
        setLoading(true);
        const branch = await branchesService.getBranchById(branchId);
        const address = mapBranchToAddress(branch);
        setBranchLabel(address.label);
        reset({
          ...mapAddressToFormValues(address),
          phone: formatPhoneForInput(address.phone),
          managerPhone: formatPhoneForInput(address.managerPhone),
        });
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load branch",
        );
        navigateTo("/branches/branches", { replace: true });
      } finally {
        setLoading(false);
      }
    };

    void loadBranch();
  }, [
    branchId,
    canCreateBranches,
    isEditMode,
    navigateTo,
    permissionsLoading,
    reset,
  ]);

  // Hours saved as free text before the picker existed, which it cannot read.
  const legacyOperatingHours = watch("operatingHours");

  const handleCancel = () => {
    navigateTo(branchId ? `/branches/branches/${branchId}` : "/branches/branches");
  };

  const onSubmit = async (values: AddressFormValues) => {
    if (!isOptionalPhoneValidForCurrency(values.phone, phoneCurrency)) {
      setError("phone", {
        type: "manual",
        message: "Enter a valid phone number",
      });
      toast.error("Enter a valid phone number");
      return;
    }

    if (!isOptionalPhoneValidForCurrency(values.managerPhone, phoneCurrency)) {
      setError("managerPhone", {
        type: "manual",
        message: "Enter a valid manager phone number",
      });
      toast.error("Enter a valid manager phone number");
      return;
    }

    const normalizedValues: AddressFormValues = {
      ...values,
      phone: normalizeOptionalPhoneForApi(values.phone, phoneCurrency) ?? "",
      managerPhone:
        normalizeOptionalPhoneForApi(values.managerPhone, phoneCurrency) ?? "",
    };

    try {
      if (branchId) {
        await branchesService.updateBranch(
          branchId,
          buildBranchPayload(normalizedValues),
        );
        // No preferred branch: saving a location must not switch the one
        // being worked in.
        await refreshBranches();
        toast.success(`Location "${values.label}" updated`);
        navigateTo(`/branches/branches/${branchId}`, { replace: true });
      } else {
        if (!canCreateBranches) {
          toast.error("You do not have permission to create branches");
          return;
        }
        if (
          branchUsage?.branchesLimit !== null &&
          branchUsage?.usedBranches !== undefined &&
          branchUsage.usedBranches >= branchUsage.branchesLimit
        ) {
          toast.error("Branch limit reached for current plan.");
          return;
        }

        const branch = await branchesService.createBranch(
          buildBranchPayload(normalizedValues),
        );
        await refreshBranches();
        toast.success(`Location "${values.label}" created`);
        navigateTo(`/branches/branches/${branch.id}`, { replace: true });
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save branch";
      if (mapApiValidationError(message, setError)) {
        toast.error("Please fix the highlighted field and try again");
      } else {
        toast.error(message);
      }
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit Location" : "Add New Location"}
        breadcrumbs={[
          { label: "Branches" },
          { label: "Branches", onClick: () => navigateTo("/branches/branches") },
          ...(isEditMode
            ? [{ label: branchLabel, onClick: () => navigateTo(`/branches/branches/${branchId}`) }]
            : []),
          { label: isEditMode ? "Edit" : "Add New" },
        ]}
        actions={[
          {
            label: "Cancel",
            icon: ArrowLeft,
            onClick: handleCancel,
            variant: "outline",
          },
          {
            label: isEditMode ? "Save Changes" : "Save Location",
            icon: Save,
            onClick: handleSubmit(onSubmit),
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black"
        >
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div className="w-20 h-20 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                <MapPin className="w-10 h-10 text-[var(--brand-primary)]" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  {isEditMode ? "Location Identity" : "New Location"}
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 mb-3">
                  Set the name and status for this new child clinic location.
                </p>
                {!isEditMode && branchUsage ? (
                  <p className="text-xs text-gray-600 dark:text-zinc-400 mb-3">
                    Branches:{" "}
                    <span className="font-medium text-gray-900 dark:text-white">
                      {branchUsage.usedBranches}
                      {branchUsage.branchesLimit === null
                        ? ""
                        : ` / ${branchUsage.branchesLimit}`}
                    </span>
                  </p>
                ) : null}
                <div className="flex gap-6">
                  <Controller
                    control={control}
                    name="isPrimary"
                    render={({ field }) => (
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(checked) => field.onChange(Boolean(checked))}
                        />
                        <span className="text-sm text-gray-700 dark:text-zinc-300">
                          Primary Location
                        </span>
                      </label>
                    )}
                  />
                  <Controller
                    control={control}
                    name="isActive"
                    render={({ field }) => (
                      <label className="flex items-center gap-2 cursor-pointer">
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(checked) => field.onChange(Boolean(checked))}
                        />
                        <span className="text-sm text-gray-700 dark:text-zinc-300">
                          Active
                        </span>
                      </label>
                    )}
                  />
                </div>
                {errors.isPrimary?.message && (
                  <p className="mt-2 text-xs text-red-500">{errors.isPrimary.message}</p>
                )}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Basic Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Location name and description.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Location Label *
                </Label>
                <Input
                  {...register("label")}
                  placeholder="e.g., Klinivate Indiranagar"
                />
                {errors.label?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.label.message}</p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Code
                </Label>
                <Input {...register("code")} placeholder="e.g., IND" />
                {errors.code?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.code.message}</p>
                )}
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Description
                </Label>
                <Textarea
                  {...register("description")}
                  rows={3}
                  placeholder="Describe this location..."
                />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Address
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Physical location of this clinic/branch.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Street Address *
                </Label>
                <Input
                  {...register("street")}
                  placeholder="Street address, building, suite"
                />
                {errors.street?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.street.message}</p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  City *
                </Label>
                <Input {...register("city")} placeholder="Bangalore" />
                {errors.city?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.city.message}</p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  State / Province *
                </Label>
                <Input {...register("state")} placeholder="Karnataka" />
                {errors.state?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.state.message}</p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  ZIP / Postal Code *
                </Label>
                <Input {...register("zip")} placeholder="560001" />
                {errors.zip?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.zip.message}</p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Country *
                </Label>
                <Controller
                  control={control}
                  name="country"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="India">India</SelectItem>
                        <SelectItem value="United States">United States</SelectItem>
                        <SelectItem value="United Kingdom">United Kingdom</SelectItem>
                        <SelectItem value="Canada">Canada</SelectItem>
                        <SelectItem value="Australia">Australia</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
                {errors.country?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.country.message}</p>
                )}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Contact Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Phone, email, and operating hours for this location.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Phone Number *
                </Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    {...phoneRegister}
                    placeholder="+91 98765 43210"
                    className="pl-10"
                  />
                </div>
                {errors.phone?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.phone.message}</p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Email Address *
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    type="email"
                    {...register("email")}
                    placeholder="branch@klinivate.com"
                    className="pl-10"
                  />
                </div>
                {errors.email?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>
                )}
              </div>
              <div className="md:col-span-2">
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Operating Hours
                </Label>
                {/* Picked rather than typed, so every branch's hours read the
                    same way ("Mon-Sat: 9:00 AM - 8:00 PM"). */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  {(["hoursFromDay", "hoursToDay"] as const).map((name) => (
                    <Controller
                      key={name}
                      control={control}
                      name={name}
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger
                            aria-label={name === "hoursFromDay" ? "Open from" : "Open until"}
                          >
                            <SelectValue
                              placeholder={name === "hoursFromDay" ? "From day" : "To day"}
                            />
                          </SelectTrigger>
                          <SelectContent>
                            {OPERATING_DAYS.map((day) => (
                              <SelectItem key={day} value={day}>
                                {day}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                  ))}
                  <div className="relative">
                    <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <Input
                      type="time"
                      aria-label="Opens at"
                      {...register("hoursOpensAt")}
                      className="pl-10"
                    />
                  </div>
                  <div className="relative">
                    <Clock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <Input
                      type="time"
                      aria-label="Closes at"
                      {...register("hoursClosesAt")}
                      className="pl-10"
                    />
                  </div>
                </div>
                {(errors.hoursOpensAt?.message || errors.hoursClosesAt?.message) && (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.hoursOpensAt?.message ?? errors.hoursClosesAt?.message}
                  </p>
                )}
                {legacyOperatingHours ? (
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    Currently saved as &ldquo;{legacyOperatingHours}&rdquo;. Pick the
                    times above to replace it, or{" "}
                    <button
                      type="button"
                      className="text-[var(--brand-primary)] hover:underline"
                      onClick={() =>
                        setValue("operatingHours", "", { shouldDirty: true })
                      }
                    >
                      clear it
                    </button>
                    .
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Branch Manager
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Primary contact person responsible for this location.
              </p>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="md:col-span-2">
                {/* Typed by hand, the manager was a name with nothing behind
                    it — a person who might not work here, spelled differently
                    on every branch. Chosen from the clinic's own staff, the
                    three fields below are read off that record instead. */}
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Manager
                </Label>
                <Select
                  value={selectedManagerId}
                  onValueChange={handleManagerSelected}
                  disabled={managersLoading}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue
                      placeholder={
                        managersLoading
                          ? "Loading staff…"
                          : "Select a staff member"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent searchPlaceholder="Search staff...">
                    {managerOptions.map((option) => (
                      <SelectItem
                        key={option.id}
                        value={option.id}
                        searchText={`${option.fullName} ${option.email}`}
                      >
                        {option.fullName}
                        {option.email ? ` · ${option.email}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!managersLoading && managerOptions.length === 0 ? (
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    No staff to choose from yet. Add a staff member first.
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Manager Email
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    type="email"
                    readOnly
                    {...register("managerEmail")}
                    placeholder="From the selected staff member"
                    className="pl-10"
                  />
                </div>
                {errors.managerEmail?.message && (
                  <p className="mt-1 text-xs text-red-500">{errors.managerEmail.message}</p>
                )}
              </div>
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Manager Phone
                </Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    readOnly
                    {...managerPhoneRegister}
                    placeholder="From the selected staff member"
                    className="pl-10"
                  />
                </div>
              </div>
            </div>
          </div>

          <button type="submit" className="hidden" aria-hidden="true" />
        </form>
      </div>
    </>
  );
}
