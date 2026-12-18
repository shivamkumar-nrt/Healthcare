"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/contexts/DashboardContext";
import { PageHeader } from "@/components/admin/layout/PageHeader";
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
import {
  formatPhoneForInput,
  isPhoneValidForCurrency,
  normalizePhoneForApi,
} from "@/lib/phone-format";
import {
  plansService,
  type PlanDurationOption,
} from "@/services/plans.service";
import { tenantsService } from "@/services/tenants.service";
import { CountryCombobox } from "./CountryCombobox";

const DEFAULT_TENANT_COUNTRY = "India";
const DEFAULT_TENANT_INDUSTRY = "Healthcare";

const subscriptionPaymentStatusOptions = [
  { value: "paid_manual", label: "Paid manually" },
  { value: "pending_payment", label: "Pending payment" },
] as const;

const baseFormSchema = z.object({
  tenantName: z.string().trim().min(2, "Tenant name is required"),
  slug: z
    .string()
    .trim()
    .min(2, "Slug is required")
    .regex(
      /^[a-z0-9-]+$/,
      "Slug must contain lowercase letters, numbers, and hyphens only",
    ),
  planId: z.string().min(1, "Plan is required"),
  contactName: z.string().trim().min(2, "Contact name is required"),
  contactEmail: z.string().trim().email("Valid contact email is required"),
  contactPhone: z
    .string()
    .trim()
    .refine(
      (value) => isPhoneValidForCurrency(value),
      "Enter a valid phone number",
    ),
  billingEmail: z.string().trim().email("Valid billing email is required"),
  country: z.string().trim().min(1, "Country is required"),
  notes: z.string().trim().optional(),
});

const buildFormSchema = (isEditMode: boolean) =>
  baseFormSchema.extend({
    subscriptionDurationMonths: isEditMode
      ? z.string().optional()
      : z.string().min(1, "Subscription duration is required"),
    subscriptionPaymentStatus: isEditMode
      ? z.enum(["paid_manual", "pending_payment"]).optional()
      : z.enum(["paid_manual", "pending_payment"]),
  });

type FormValues = z.infer<typeof baseFormSchema> & {
  subscriptionDurationMonths: string | undefined;
  subscriptionPaymentStatus: "paid_manual" | "pending_payment" | undefined;
};

interface Props {
  tenantId?: string;
}

export function CreateTenantPage({ tenantId }: Props) {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [plans, setPlans] = useState<
    Array<{ id: string; name: string; durationOptions: PlanDurationOption[] }>
  >([]);
  const isEditMode = Boolean(tenantId);

  const {
    register,
    reset,
    setValue,
    setError,
    watch,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(buildFormSchema(isEditMode)),
    defaultValues: {
      tenantName: "",
      slug: "",
      planId: "",
      subscriptionDurationMonths: "",
      subscriptionPaymentStatus: "paid_manual",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
      billingEmail: "",
      country: DEFAULT_TENANT_COUNTRY,
      notes: "",
    },
  });
  const contactPhoneRegister = register("contactPhone", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(event.target.value);
    },
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [plansResult, tenant] = await Promise.all([
          plansService.getPlans(
            { status: "active" },
            { page: 1, pageSize: 200 },
          ),
          isEditMode && tenantId
            ? tenantsService.getTenantById(tenantId)
            : Promise.resolve(null),
        ]);

        setPlans(
          plansResult.data
            // A custom plan made for another clinic is not offered here.
            .filter(
              (item) =>
                !item.tenantName || (isEditMode && item.tenantId === tenantId),
            )
            .map((item) => ({
              id: item.id,
              name: item.name,
              durationOptions: item.durationOptions ?? [],
            })),
        );

        if (tenant) {
          reset({
            tenantName: tenant.name,
            slug: tenant.slug,
            planId: tenant.planId ?? "",
            subscriptionDurationMonths: "",
            subscriptionPaymentStatus: "paid_manual",
            contactName: tenant.admin?.fullName ?? "",
            contactEmail: tenant.admin?.email ?? "",
            contactPhone: formatPhoneForInput(tenant.admin?.phoneNumber),
            billingEmail: tenant.profile?.billingEmail ?? "",
            // Edit shows what was saved, not the create-form default.
            country: tenant.profile?.country ?? "",
            notes: tenant.profile?.notes ?? "",
          });
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load form",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [isEditMode, reset, tenantId]);

  const handleReset = () => {
    if (isEditMode && tenantId) {
      void tenantsService.getTenantById(tenantId).then((tenant) => {
        reset({
          tenantName: tenant.name,
          slug: tenant.slug,
          planId: tenant.planId ?? "",
          subscriptionDurationMonths: "",
          subscriptionPaymentStatus: "paid_manual",
          contactName: tenant.admin?.fullName ?? "",
          contactEmail: tenant.admin?.email ?? "",
          contactPhone: formatPhoneForInput(tenant.admin?.phoneNumber),
          billingEmail: tenant.profile?.billingEmail ?? "",
          country: tenant.profile?.country ?? "",
          notes: tenant.profile?.notes ?? "",
        });
      });
      return;
    }

    reset();
  };

  const selectedPlanId = watch("planId");
  const selectedDurationMonths = watch("subscriptionDurationMonths");
  const selectedPlan = plans.find((plan) => plan.id === selectedPlanId) ?? null;

  useEffect(() => {
    if (isEditMode) {
      return;
    }

    const durationOptions = selectedPlan?.durationOptions ?? [];
    if (!selectedPlan || durationOptions.length === 0) {
      setValue("subscriptionDurationMonths", "", { shouldValidate: true });
      return;
    }

    const hasSelectedDuration = durationOptions.some(
      (option) => String(option.durationMonths) === selectedDurationMonths,
    );
    if (!hasSelectedDuration) {
      setValue(
        "subscriptionDurationMonths",
        String(durationOptions[0].durationMonths),
        {
          shouldValidate: true,
        },
      );
    }
  }, [isEditMode, selectedDurationMonths, selectedPlan, setValue]);

  const onSubmit = async (values: FormValues) => {
    try {
      setSaving(true);
      const payload = {
        tenantName: values.tenantName,
        slug: values.slug,
        planId: values.planId,
        contactName: values.contactName,
        contactEmail: values.contactEmail,
        contactPhone: normalizePhoneForApi(values.contactPhone),
        billingEmail: values.billingEmail,
        country: values.country,
        notes: values.notes,
      };
      if (isEditMode && tenantId) {
        // Industry has no field on this form; editing must not overwrite the
        // clinic's saved industry with the create default.
        await tenantsService.updateTenant(tenantId, payload);
        toast.success("Tenant updated successfully");
        router.push(`/tenants?refresh=${Date.now()}`);
        return;
      } else {
        const subscriptionDurationMonths = Number(
          values.subscriptionDurationMonths,
        );
        if (
          !Number.isInteger(subscriptionDurationMonths) ||
          subscriptionDurationMonths < 1
        ) {
          throw new Error("Select a subscription duration");
        }
        const created = await tenantsService.createTenant({
          ...payload,
          industry: DEFAULT_TENANT_INDUSTRY,
          subscriptionDurationMonths,
          subscriptionPaymentStatus:
            values.subscriptionPaymentStatus ?? "paid_manual",
        });
        if (created.adminPasswordEmailSent === false) {
          // The tenant exists; only the email failed. Say so plainly.
          toast.warning(
            `Tenant created, but the account setup email to ${values.contactEmail} could not be sent${
              created.adminPasswordEmailError
                ? ` (${created.adminPasswordEmailError})`
                : ""
            }. Fix the email settings, then have the administrator use "Forgot password" on their clinic sign-in page.`,
            { duration: 15000 },
          );
        } else {
          toast.success(
            `Tenant created. The clinic link and a set-password link were emailed to ${values.contactEmail}.`,
          );
        }
      }
      router.push("/tenants");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save tenant";
      const lower = message.toLowerCase();
      if (lower.includes("slug") || lower.includes("subdomain")) {
        setError("slug", { type: "server", message }, { shouldFocus: true });
      } else if (lower.includes("contact email")) {
        setError(
          "contactEmail",
          { type: "server", message },
          { shouldFocus: true },
        );
      } else if (lower.includes("country")) {
        setError("country", { type: "server", message });
      }
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit Tenant" : "Create Tenant"}
        breadcrumbs={[
          {
            label: "Tenants",
            onClick: () => router.push("/tenants"),
          },
          {
            label: "All Tenants",
            onClick: () => router.push("/tenants"),
          },
          { label: isEditMode ? "Edit Tenant" : "Create Tenant" },
        ]}
        actions={[
          ...(!isEditMode
            ? [
                {
                  label: "Reset",
                  icon: RotateCcw,
                  onClick: handleReset,
                  variant: "outline" as const,
                  disabled: loading || saving,
                },
              ]
            : []),
          {
            label: saving
              ? "Saving..."
              : isEditMode
                ? "Save Changes"
                : "Create Tenant",
            icon: saving ? Loader2 : Check,
            onClick: handleSubmit(onSubmit),
            variant: "primary",
            disabled: loading || saving,
          },
        ]}
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Tenant Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Basic details about the tenant organization including name,
                domain, and subscription plan.
              </p>
            </div>

            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="tenantName">Tenant Name *</Label>
                  <Input id="tenantName" {...register("tenantName")} />
                  {errors.tenantName ? (
                    <p className="text-xs text-red-500">
                      {errors.tenantName.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="slug">Domain *</Label>
                  <Input
                    id="slug"
                    {...register("slug")}
                    placeholder="sunrise-clinic"
                  />
                  {errors.slug ? (
                    <p className="text-xs text-red-500">
                      {errors.slug.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="planId">Plan *</Label>
                  <Select
                    value={watch("planId")}
                    onValueChange={(value) =>
                      setValue("planId", value, { shouldValidate: true })
                    }
                  >
                    <SelectTrigger id="planId">
                      <SelectValue placeholder="Select a plan" />
                    </SelectTrigger>
                    <SelectContent>
                      {plans.map((plan) => (
                        <SelectItem key={plan.id} value={plan.id}>
                          {plan.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.planId ? (
                    <p className="text-xs text-red-500">
                      {errors.planId.message}
                    </p>
                  ) : isEditMode ? (
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      Changing the plan also moves the clinic&apos;s active
                      subscription to it, without a charge.
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800"></div>

          {!isEditMode ? (
            <>
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Subscription Setup
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Initial subscription status and duration for this tenant.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="subscriptionDurationMonths">
                        Duration *
                      </Label>
                      <Select
                        value={watch("subscriptionDurationMonths") ?? ""}
                        onValueChange={(value) =>
                          setValue("subscriptionDurationMonths", value, {
                            shouldValidate: true,
                          })
                        }
                        disabled={
                          !selectedPlan ||
                          selectedPlan.durationOptions.length === 0
                        }
                      >
                        <SelectTrigger id="subscriptionDurationMonths">
                          <SelectValue placeholder="Select duration" />
                        </SelectTrigger>
                        <SelectContent>
                          {(selectedPlan?.durationOptions ?? []).map(
                            (option) => (
                              <SelectItem
                                key={option.durationMonths}
                                value={String(option.durationMonths)}
                              >
                                {option.durationMonths === 1
                                  ? "1 month"
                                  : `${option.durationMonths} months`}
                              </SelectItem>
                            ),
                          )}
                        </SelectContent>
                      </Select>
                      {errors.subscriptionDurationMonths ? (
                        <p className="text-xs text-red-500">
                          {errors.subscriptionDurationMonths.message}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="subscriptionPaymentStatus">
                        Payment Status *
                      </Label>
                      <Select
                        value={
                          watch("subscriptionPaymentStatus") ?? "paid_manual"
                        }
                        onValueChange={(value) =>
                          setValue(
                            "subscriptionPaymentStatus",
                            value as FormValues["subscriptionPaymentStatus"],
                            { shouldValidate: true },
                          )
                        }
                      >
                        <SelectTrigger id="subscriptionPaymentStatus">
                          <SelectValue placeholder="Select payment status" />
                        </SelectTrigger>
                        <SelectContent>
                          {subscriptionPaymentStatusOptions.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {errors.subscriptionPaymentStatus ? (
                        <p className="text-xs text-red-500">
                          {errors.subscriptionPaymentStatus.message}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-zinc-800"></div>
            </>
          ) : null}

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Contact Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Primary contact person details for communication and billing
                purposes.
              </p>
            </div>

            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="contactName">Contact Name *</Label>
                  <Input id="contactName" {...register("contactName")} />
                  {errors.contactName ? (
                    <p className="text-xs text-red-500">
                      {errors.contactName.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="contactEmail">Contact Email *</Label>
                  <Input
                    id="contactEmail"
                    type="email"
                    {...register("contactEmail")}
                  />
                  {errors.contactEmail ? (
                    <p className="text-xs text-red-500">
                      {errors.contactEmail.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="contactPhone">Contact Phone *</Label>
                  <Input
                    id="contactPhone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    {...contactPhoneRegister}
                  />
                  {errors.contactPhone ? (
                    <p className="text-xs text-red-500">
                      {errors.contactPhone.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="country">Country *</Label>
                  <CountryCombobox
                    id="country"
                    value={watch("country") ?? ""}
                    invalid={Boolean(errors.country)}
                    onChange={(value) =>
                      setValue("country", value, {
                        shouldValidate: true,
                        shouldDirty: true,
                      })
                    }
                  />
                  {errors.country ? (
                    <p className="text-xs text-red-500">
                      {errors.country.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="billingEmail">Billing Email *</Label>
                  <Input
                    id="billingEmail"
                    type="email"
                    {...register("billingEmail")}
                  />
                  {errors.billingEmail ? (
                    <p className="text-xs text-red-500">
                      {errors.billingEmail.message}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800"></div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Additional Notes
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Add any special notes or comments about this tenant.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                {...register("notes")}
                className="min-h-[100px]"
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
