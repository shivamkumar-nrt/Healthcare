"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme } from "@/contexts/ThemeContext";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  CURRENCIES,
  CURRENCY_SYMBOL_BY_CODE,
  Divider,
  GatewayConfig,
  INITIAL_GATEWAY_FORM,
  INITIAL_SHARED_FORM,
  MASKED_SECRET,
  SettingsSection,
  type GatewayForm,
  type SharedForm,
} from "@/components/admin/pages/settings/PaymentGatewaySettings";
import {
  settingsService,
  type PaymentGatewaySettings,
} from "@/services/settings.service";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
  normalizeOptionalPhoneForApi,
} from "@/lib/phone-format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function TenantPaymentGatewaySettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const { setCurrencySymbol } = useTheme();
  const canSettingUpdate = can("settings.payment-gateway", "update");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const tenantInitialSharedForm: SharedForm = {
    ...INITIAL_SHARED_FORM,
    currency: "INR",
  };
  const [sharedForm, setSharedForm] = useState<SharedForm>(tenantInitialSharedForm);
  const [stripeForm, setStripeForm] =
    useState<GatewayForm>(INITIAL_GATEWAY_FORM);
  const [razorpayForm, setRazorpayForm] =
    useState<GatewayForm>(INITIAL_GATEWAY_FORM);

  const applySettingsToForms = useCallback((data: PaymentGatewaySettings) => {
    const resolvedCurrency = data.defaultCurrency || "INR";
    setSharedForm({
      currency: resolvedCurrency,
      descriptorText: data.statementDescriptor || "KLINIVATE.COM",
      supportPhone: formatPhoneForInput(data.supportPhone),
    });

    setRazorpayForm({
      testMode: data.razorpayTestMode,
      publishable: data.razorpayPublishableKey || "",
      secret: data.razorpaySecretConfigured ? MASKED_SECRET : "",
      webhookSecret: data.razorpayWebhookSecretConfigured ? MASKED_SECRET : "",
    });

    setStripeForm({
      testMode: data.stripeTestMode,
      publishable: data.stripePublishableKey || "",
      secret: data.stripeSecretConfigured ? MASKED_SECRET : "",
      webhookSecret: data.stripeWebhookSecretConfigured ? MASKED_SECRET : "",
    });

    const symbol =
      CURRENCY_SYMBOL_BY_CODE[resolvedCurrency] || resolvedCurrency;
    setCurrencySymbol(symbol);
  }, [setCurrencySymbol]);

  useEffect(() => {
    const loadSettings = async () => {
      try {
        setLoading(true);
        const data = await settingsService.getPaymentGatewaySettings();
        applySettingsToForms(data);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load payment gateway settings",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadSettings();
  }, [applySettingsToForms]);

  const handleSave = async () => {
    if (!isOptionalPhoneValidForCurrency(sharedForm.supportPhone)) {
      toast.error("Enter a valid support phone number");
      return;
    }

    try {
      setSaving(true);
      const data = await settingsService.updatePaymentGatewaySettings({
        defaultCurrency: sharedForm.currency,
        statementDescriptor: sharedForm.descriptorText,
        supportPhone: normalizeOptionalPhoneForApi(sharedForm.supportPhone) ?? null,
        razorpayTestMode: razorpayForm.testMode,
        razorpayPublishableKey: razorpayForm.publishable,
        razorpaySecretKey:
          razorpayForm.secret === MASKED_SECRET ? "" : razorpayForm.secret,
        razorpayWebhookSecret:
          razorpayForm.webhookSecret === MASKED_SECRET
            ? ""
            : razorpayForm.webhookSecret,
        stripeTestMode: stripeForm.testMode,
        stripePublishableKey: stripeForm.publishable,
        stripeSecretKey:
          stripeForm.secret === MASKED_SECRET ? "" : stripeForm.secret,
        stripeWebhookSecret:
          stripeForm.webhookSecret === MASKED_SECRET
            ? ""
            : stripeForm.webhookSecret,
      });
      applySettingsToForms(data);
      const resolvedCurrency = data.defaultCurrency || "INR";
      const symbol =
        CURRENCY_SYMBOL_BY_CODE[resolvedCurrency] || resolvedCurrency;
      setCurrencySymbol(symbol);
      try {
        await settingsService.updateBrandingSettings({ currencySymbol: symbol });
      } catch {
        // Payment settings save should still succeed even if branding sync fails.
      }
      toast.success("Payment gateway settings saved successfully");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save payment gateway settings",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setSharedForm(tenantInitialSharedForm);
    setStripeForm(INITIAL_GATEWAY_FORM);
    setRazorpayForm(INITIAL_GATEWAY_FORM);
    toast.info("Settings reset to defaults");
  };

  const tabFirst =
    "rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap";
  const tabMid =
    "rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap";

  return (
    <>
      <PageHeader
        title={activeTab.label}
        breadcrumbs={[
          { label: "Settings", onClick: () => undefined },
          { label: activeTab.label },
        ]}
        actions={[
          ...(canSettingUpdate
            ? [
                {
                  label: "Reset",
                  icon: RotateCcw,
                  onClick: handleReset,
                  variant: "outline" as const,
                  disabled: saving,
                },
                {
                  label: saving
                    ? "Saving..."
                    : loading
                      ? "Loading..."
                      : "Save Changes",
                  icon: saving || loading ? Loader2 : Check,
                  onClick: handleSave,
                  variant: "primary" as const,
                  disabled: saving || loading,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <SettingsSection
            title="Currency and Region"
            description="Set the default currency for patient-facing billing and checkout for this tenant."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Default Currency
                </Label>
                <Select
                  value={sharedForm.currency}
                  disabled={!canSettingUpdate}
                  onValueChange={(currency) =>
                    setSharedForm((prev) => ({ ...prev, currency }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select currency" />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((currency) => (
                      <SelectItem key={currency.code} value={currency.code}>
                        {currency.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </SettingsSection>

          <Divider />

          <SettingsSection
            title="Statement Descriptor"
            description="The text shown on customer bank statements for this tenant."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Descriptor Text
                </Label>
                <Input
                  disabled={!canSettingUpdate}
                  placeholder="KLINIVATE.COM"
                  maxLength={22}
                  value={sharedForm.descriptorText}
                  onChange={(event) =>
                    setSharedForm((prev) => ({
                      ...prev,
                      descriptorText: event.target.value.toUpperCase(),
                    }))
                  }
                />
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-1">
                  Max 22 characters. Alphanumeric only.
                </p>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Support Phone (optional)
                </Label>
                <Input
                  disabled={!canSettingUpdate}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+91 98765 43210"
                  value={sharedForm.supportPhone}
                  onChange={(event) =>
                    setSharedForm((prev) => ({
                      ...prev,
                      supportPhone: formatPhoneForInput(event.target.value),
                    }))
                  }
                />
              </div>
            </div>
          </SettingsSection>

          <Divider />

          <Tabs defaultValue="razorpay" className="w-full">
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <TabsTrigger value="razorpay" className={tabFirst}>
                Razorpay
              </TabsTrigger>
              <TabsTrigger value="stripe" className={tabMid}>
                Stripe
              </TabsTrigger>
            </TabsList>

            <TabsContent value="razorpay" className="mt-0 p-0">
              <GatewayConfig
                gateway="razorpay"
                value={razorpayForm}
                onChange={setRazorpayForm}
                readOnly={!canSettingUpdate}
              />
            </TabsContent>

            <TabsContent value="stripe" className="mt-0 p-0">
              <GatewayConfig
                gateway="stripe"
                value={stripeForm}
                onChange={setStripeForm}
                readOnly={!canSettingUpdate}
              />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
