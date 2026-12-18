"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import {
  Divider,
  SettingsSection,
} from "@/components/admin/pages/settings/PaymentGatewaySettings";
import { MessageTemplatesSection } from "@/components/tenant/features/pharmacy/MessageTemplatesSection";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Controller } from "react-hook-form";
import { resetStockSupplyMode } from "./use-stock-supply-mode";
import {
  pharmacyService,
  type PharmacyPosSettings,
  type PharmacyLocationOption,
  type PharmacyWarehouseOption,
} from "@/services/pharmacy.service";

const posSettingsSchema = z
  .object({
    invoicePrefix: z
      .string()
      .trim()
      .min(1, "Invoice prefix is required")
      .max(20),
    receiptHeaderText: z.string().trim().max(255).optional().or(z.literal("")),
    receiptFooterText: z.string().trim().max(2000).optional().or(z.literal("")),
    taxLabel: z.string().trim().min(1, "Tax label is required").max(40),
    defaultTaxPercent: z.number().min(0).max(100),
    defaultPaymentMethod: z.enum(["Cash", "Card", "UPI"]),
    defaultDiscountPercent: z.number().min(0).max(100),
    holdBillExpiryMinutes: z.number().int().min(1).max(1440),
    salesReturnWindowDays: z.number().int().min(0).max(365),
    requireAdjustmentReason: z.boolean(),
    enableMultiplePharmacies: z.boolean(),
    defaultWarehouseId: z.string().optional().or(z.literal("")),
    defaultPharmacyId: z.string().optional().or(z.literal("")),
    warehouseManagementEnabled: z.boolean(),
    warehouseMode: z.enum(["godown", "hub"]),
    hubPharmacyId: z.string().optional().or(z.literal("")),
  })
  .superRefine((values, ctx) => {
    if (
      values.warehouseManagementEnabled &&
      values.warehouseMode === "hub" &&
      !values.hubPharmacyId
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["hubPharmacyId"],
        message: "Choose the master pharmacy (hub)",
      });
    }
  });
// No client-side "default godown required" rule any more: a godown is
// optional. A clinic switching on with no godown and no pharmacy gets a first
// pharmacy holding its stock; one with either is asked by the server to name
// a default, and that message lands on the default godown field.

type PosSettingsFormValues = z.infer<typeof posSettingsSchema>;

const emptyValues: PosSettingsFormValues = {
  invoicePrefix: "PSL",
  receiptHeaderText: "",
  receiptFooterText: "",
  taxLabel: "GST",
  defaultTaxPercent: 0,
  defaultPaymentMethod: "Cash",
  defaultDiscountPercent: 0,
  holdBillExpiryMinutes: 120,
  salesReturnWindowDays: 30,
  requireAdjustmentReason: true,
  enableMultiplePharmacies: false,
  defaultWarehouseId: "",
  defaultPharmacyId: "",
  warehouseManagementEnabled: false,
  warehouseMode: "godown",
  hubPharmacyId: "",
};

const toFormValues = (
  settings: PharmacyPosSettings,
): PosSettingsFormValues => ({
  invoicePrefix: settings.invoicePrefix,
  receiptHeaderText: settings.receiptHeaderText ?? "",
  receiptFooterText: settings.receiptFooterText ?? "",
  taxLabel: settings.taxLabel,
  defaultTaxPercent: settings.defaultTaxPercent,
  defaultPaymentMethod: settings.defaultPaymentMethod,
  defaultDiscountPercent: settings.defaultDiscountPercent,
  holdBillExpiryMinutes: settings.holdBillExpiryMinutes,
  salesReturnWindowDays: settings.salesReturnWindowDays ?? 30,
  requireAdjustmentReason: settings.requireAdjustmentReason,
  enableMultiplePharmacies: settings.enableMultiplePharmacies,
  defaultWarehouseId: settings.defaultWarehouseId ?? "",
  defaultPharmacyId: settings.defaultPharmacyId ?? "",
  warehouseManagementEnabled: Boolean(settings.warehouseManagementEnabled),
  warehouseMode: settings.warehouseMode ?? "godown",
  hubPharmacyId: settings.hubPharmacyId ?? "",
});

function mapServerError(
  message: string,
  setError: ReturnType<typeof useForm<PosSettingsFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();
  if (lowered.includes("prefix"))
    return setError("invoicePrefix", { type: "server", message });
  if (lowered.includes("header"))
    return setError("receiptHeaderText", { type: "server", message });
  if (lowered.includes("footer"))
    return setError("receiptFooterText", { type: "server", message });
  if (lowered.includes("tax"))
    return setError("taxLabel", { type: "server", message });
  if (lowered.includes("discount"))
    return setError("defaultDiscountPercent", { type: "server", message });
  if (lowered.includes("payment"))
    return setError("defaultPaymentMethod", { type: "server", message });
  if (lowered.includes("hub"))
    return setError("hubPharmacyId", { type: "server", message });
  if (lowered.includes("default pharmacy"))
    return setError("defaultPharmacyId", { type: "server", message });
  if (lowered.includes("warehouse") || lowered.includes("godown"))
    return setError("defaultWarehouseId", { type: "server", message });
  // Checked before the "expiry"/"hold" rule below: the return-window message
  // reads "Returns are accepted within N days", and letting the hold-bill rule
  // claim it would put the error on the wrong field.
  if (lowered.includes("return"))
    return setError("salesReturnWindowDays", { type: "server", message });
  if (lowered.includes("expiry") || lowered.includes("hold"))
    return setError("holdBillExpiryMinutes", { type: "server", message });
}

export function PosSettingsPage() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canSave = can("pharmacy.dispensing", "issue");
  const [savedSettings, setSavedSettings] =
    useState<PharmacyPosSettings | null>(null);
  const [warehouses, setWarehouses] = useState<PharmacyWarehouseOption[]>([]);
  // Pharmacies a supplier delivery may go straight into. Listed only while
  // multiple pharmacies are on; the list endpoint refuses otherwise.
  const [receivingPharmacies, setReceivingPharmacies] = useState<
    PharmacyLocationOption[]
  >([]);
  // Every pharmacy, for choosing the hub.
  const [allPharmacies, setAllPharmacies] = useState<PharmacyLocationOption[]>(
    [],
  );
  const [loading, setLoading] = useState(true);

  const {
    register,
    control,
    reset,
    handleSubmit,
    setError,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<PosSettingsFormValues>({
    resolver: zodResolver(posSettingsSchema),
    defaultValues: emptyValues,
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [data, warehouseOptions, pharmacyOptions] = await Promise.all([
          pharmacyService.getPosSettings(),
          pharmacyService.listWarehouseOptions(),
          pharmacyService
            .listPharmacyOptions()
            .catch(() => [] as PharmacyLocationOption[]),
        ]);
        setWarehouses(warehouseOptions);
        setReceivingPharmacies(
          pharmacyOptions.filter((option) => option.receivesFromSupplier),
        );
        setAllPharmacies(pharmacyOptions);
        setSavedSettings(data);
        reset(toFormValues(data));
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load POS settings",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [reset]);

  const warehouseOn = watch("warehouseManagementEnabled");
  const warehouseMode = watch("warehouseMode");
  const godownMode = warehouseOn && warehouseMode === "godown";

  const onSubmit = async (values: PosSettingsFormValues) => {
    try {
      const wm = values.warehouseManagementEnabled;
      const {
        warehouseMode,
        hubPharmacyId,
        defaultWarehouseId,
        defaultPharmacyId,
        ...rest
      } = values;
      const updated = await pharmacyService.updatePosSettings({
        ...rest,
        // Only what the chosen mode uses is sent.
        warehouseManagementEnabled: wm,
        ...(wm ? { warehouseMode } : {}),
        ...(wm && warehouseMode === "hub"
          ? { hubPharmacyId: hubPharmacyId || null }
          : {}),
        ...(wm && warehouseMode === "godown"
          ? { defaultWarehouseId: defaultWarehouseId || null }
          : {}),
        ...(!wm ? { defaultPharmacyId: defaultPharmacyId || null } : {}),
      });
      resetStockSupplyMode();
      setSavedSettings(updated);
      reset(toFormValues(updated));
      toast.success("POS settings saved successfully");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save POS settings";
      mapServerError(message, setError);
      toast.error(message);
    }
  };

  const handleReset = () => {
    reset(savedSettings ? toFormValues(savedSettings) : emptyValues);
    toast.info("POS settings reset");
  };

  return (
    <>
      <PageHeader
        title={activeTab.label || "POS Settings"}
        breadcrumbs={[{ label: "Pharmacy" }, { label: "POS Settings" }]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline" as const,
            disabled: loading || isSubmitting,
          },
          ...(canSave
            ? [
                {
                  label: isSubmitting ? "Saving..." : "Save Changes",
                  icon: Check,
                  onClick: handleSubmit(onSubmit),
                  variant: "primary" as const,
                  disabled: loading || isSubmitting,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 py-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
          <SettingsSection
            title="Receipt Identity"
            description="Manage invoice prefix and printed receipt texts for the pharmacy POS."
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Invoice Prefix
                </Label>
                <Input
                  {...register("invoicePrefix")}
                  disabled={loading || isSubmitting}
                />
                {errors.invoicePrefix ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.invoicePrefix.message}
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Tax Label
                </Label>
                <Input
                  {...register("taxLabel")}
                  disabled={loading || isSubmitting}
                />
                {errors.taxLabel ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.taxLabel.message}
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Default Tax %
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  {...register("defaultTaxPercent", { valueAsNumber: true })}
                  disabled={loading || isSubmitting}
                />
                {errors.defaultTaxPercent ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.defaultTaxPercent.message}
                  </p>
                ) : null}
              </div>
              <div className="md:col-span-2">
                <Label className="mb-2 block text-xs font-medium">
                  Receipt Header
                </Label>
                <Input
                  {...register("receiptHeaderText")}
                  disabled={loading || isSubmitting}
                />
                {errors.receiptHeaderText ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.receiptHeaderText.message}
                  </p>
                ) : null}
              </div>
              <div className="md:col-span-2">
                <Label className="mb-2 block text-xs font-medium">
                  Receipt Footer
                </Label>
                <Textarea
                  {...register("receiptFooterText")}
                  disabled={loading || isSubmitting}
                />
                {errors.receiptFooterText ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.receiptFooterText.message}
                  </p>
                ) : null}
              </div>
            </div>
          </SettingsSection>

          <Divider />

          <SettingsSection
            title="Operational Defaults"
            description="Configure how the pharmacy POS behaves by default for staff."
          >
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Default Payment Method
                </Label>
                <Controller
                  control={control}
                  name="defaultPaymentMethod"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={loading || isSubmitting}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select payment method" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Cash">Cash</SelectItem>
                        <SelectItem value="Card">Card</SelectItem>
                        <SelectItem value="UPI">UPI</SelectItem>
                      </SelectContent>
                    </Select>
                  )}
                />
                {errors.defaultPaymentMethod ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.defaultPaymentMethod.message}
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Hold Bill Expiry (Minutes)
                </Label>
                <Input
                  type="number"
                  {...register("holdBillExpiryMinutes", {
                    valueAsNumber: true,
                  })}
                  disabled={loading || isSubmitting}
                />
                {errors.holdBillExpiryMinutes ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.holdBillExpiryMinutes.message}
                  </p>
                ) : null}
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Sales Return Window (Days)
                </Label>
                <Input
                  type="number"
                  {...register("salesReturnWindowDays", {
                    valueAsNumber: true,
                  })}
                  disabled={loading || isSubmitting}
                />
                {errors.salesReturnWindowDays ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.salesReturnWindowDays.message}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    How long after an invoice a return is still accepted. Use 0
                    for same-day returns only.
                  </p>
                )}
              </div>
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Default Discount %
                </Label>
                <Input
                  type="number"
                  step="0.01"
                  {...register("defaultDiscountPercent", {
                    valueAsNumber: true,
                  })}
                  disabled={loading || isSubmitting}
                />
                {errors.defaultDiscountPercent ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.defaultDiscountPercent.message}
                  </p>
                ) : null}
              </div>
              <div className="md:col-span-2">
                <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-3 dark:border-zinc-800">
                  <div>
                    <p className="text-sm font-medium text-gray-900 dark:text-white">
                      Require adjustment/return reason
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      Force staff to include a note whenever they adjust an
                      existing sale.
                    </p>
                  </div>
                  <Controller
                    control={control}
                    name="requireAdjustmentReason"
                    render={({ field }) => (
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        disabled={loading || isSubmitting}
                      />
                    )}
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-3 dark:border-zinc-800">
                  <div>
                    <p className="text-sm font-medium text-gray-900 dark:text-white">
                      Enable multiple pharmacies
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      Keep separate stock for each pharmacy.
                    </p>
                  </div>
                  <Controller
                    control={control}
                    name="enableMultiplePharmacies"
                    render={({ field }) => (
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        disabled={loading || isSubmitting}
                      />
                    )}
                  />
                </div>
              </div>
              <div className="md:col-span-2">
                <div className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-3 dark:border-zinc-800">
                  <div>
                    <p className="text-sm font-medium text-gray-900 dark:text-white">
                      Enable warehouse management
                    </p>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      Off: no godown anywhere, each pharmacy receives its own
                      stock. On: stock is received centrally (a godown, or a
                      master pharmacy) and pharmacies get it by requisition.
                    </p>
                  </div>
                  <Controller
                    control={control}
                    name="warehouseManagementEnabled"
                    render={({ field }) => (
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        disabled={loading || isSubmitting}
                      />
                    )}
                  />
                </div>
              </div>
              {warehouseOn ? (
                <div>
                  <Label className="mb-2 block text-xs font-medium">
                    Warehouse Mode
                  </Label>
                  <Controller
                    control={control}
                    name="warehouseMode"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                        disabled={loading || isSubmitting}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select mode" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="godown">
                            Godown — deliveries go into a godown
                          </SelectItem>
                          <SelectItem value="hub">
                            Hub — one master pharmacy receives everything
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              ) : null}
              {warehouseOn && warehouseMode === "hub" ? (
                <div>
                  <Label className="mb-2 block text-xs font-medium">
                    Master Pharmacy (Hub)
                  </Label>
                  <Controller
                    control={control}
                    name="hubPharmacyId"
                    render={({ field }) => (
                      <Select
                        value={field.value || "none"}
                        onValueChange={(value) =>
                          field.onChange(value === "none" ? "" : value)
                        }
                        disabled={loading || isSubmitting}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select pharmacy" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Not selected</SelectItem>
                          {allPharmacies.map((pharmacy) => (
                            <SelectItem key={pharmacy.id} value={pharmacy.id}>
                              {pharmacy.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.hubPharmacyId ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.hubPharmacyId.message}
                    </p>
                  ) : null}
                </div>
              ) : null}
              {godownMode ? (
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Default Godown
                </Label>
                <Controller
                  control={control}
                  name="defaultWarehouseId"
                  render={({ field }) => (
                    <Select
                      value={field.value || "none"}
                      onValueChange={(value) =>
                        field.onChange(value === "none" ? "" : value)
                      }
                      disabled={loading || isSubmitting}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select warehouse" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not selected</SelectItem>
                        {warehouses.map((warehouse) => (
                          <SelectItem key={warehouse.id} value={warehouse.id}>
                            {warehouse.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {errors.defaultWarehouseId ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.defaultWarehouseId.message}
                  </p>
                ) : null}
              </div>
              ) : null}
              {!warehouseOn ? (
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Default Pharmacy
                </Label>
                <Controller
                  control={control}
                  name="defaultPharmacyId"
                  render={({ field }) => (
                    <Select
                      value={field.value || "none"}
                      onValueChange={(value) =>
                        field.onChange(value === "none" ? "" : value)
                      }
                      disabled={loading || isSubmitting}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select pharmacy" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Not selected</SelectItem>
                        {receivingPharmacies.map((pharmacy) => (
                          <SelectItem key={pharmacy.id} value={pharmacy.id}>
                            {pharmacy.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                  Takes stock that is not yet placed at a pharmacy.
                </p>
                {errors.defaultPharmacyId ? (
                  <p className="mt-1 text-xs text-red-500">
                    {errors.defaultPharmacyId.message}
                  </p>
                ) : null}
              </div>
              ) : null}
            </div>
          </SettingsSection>

          {/* §6: the exact words patients receive. Kept on this page rather
              than a route of its own because it is the same question as the
              printed receipt text above it — what does the clinic say. */}
          <SettingsSection
            title="Patient Messages"
            description="The wording of every message the pharmacy sends. Leave a message untouched and the built-in text is used."
          >
            <MessageTemplatesSection />
          </SettingsSection>
        </div>
      </div>
    </>
  );
}
