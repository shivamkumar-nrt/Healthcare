"use client";

import { useCallback, useEffect, useState } from "react";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import {
  Check,
  RotateCcw,
  Info,
  Eye,
  EyeOff,
  Webhook,
  ExternalLink,
  Loader2,
} from "lucide-react";
import {
  settingsService,
  type PaymentGatewaySettings as PaymentGatewaySettingsData,
} from "@/services/settings.service";
import { useTheme } from "@/contexts/ThemeContext";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
  normalizeOptionalPhoneForApi,
} from "@/lib/phone-format";
import { buildPaymentGatewayWebhookUrl } from "@/lib/payment-gateway-webhook-url";

export const CURRENCIES = [
  { code: "USD", label: "USD - US Dollar" },
  { code: "EUR", label: "EUR - Euro" },
  { code: "GBP", label: "GBP - British Pound" },
  { code: "INR", label: "INR - Indian Rupee" },
  { code: "AUD", label: "AUD - Australian Dollar" },
  { code: "CAD", label: "CAD - Canadian Dollar" },
];

export const CURRENCY_SYMBOL_BY_CODE: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  INR: "₹",
  AUD: "A$",
  CAD: "C$",
};

export function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
      <div>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
          {title}
        </h3>
        <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
          {description}
        </p>
      </div>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

export function Divider() {
  return <div className="border-t border-gray-200 dark:border-zinc-800" />;
}

export type Gateway = "stripe" | "razorpay";

export interface GatewayForm {
  testMode: boolean;
  publishable: string;
  secret: string;
  webhookSecret: string;
}

export const INITIAL_GATEWAY_FORM: GatewayForm = {
  testMode: true,
  publishable: "",
  secret: "",
  webhookSecret: "",
};

export interface SharedForm {
  currency: string;
  descriptorText: string;
  supportPhone: string;
}

export const INITIAL_SHARED_FORM: SharedForm = {
  currency: "INR",
  descriptorText: "KLINIVATE.COM",
  supportPhone: "",
};
export const MASKED_SECRET = "********";

export function GatewayConfig({
  gateway,
  value,
  onChange,
  readOnly = false,
}: {
  gateway: Gateway;
  value: GatewayForm;
  onChange: (next: GatewayForm) => void;
  readOnly?: boolean;
}) {
  const [showSecret, setShowSecret] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [copied, setCopied] = useState(false);
  const isStripe = gateway === "stripe";
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const pkPrefix = isStripe
    ? `pk_${value.testMode ? "test" : "live"}_`
    : `rzp_${value.testMode ? "test" : "live"}_`;
  const skPrefix = isStripe
    ? `sk_${value.testMode ? "test" : "live"}_`
    : "key_secret_";
  const webhookUrl = buildPaymentGatewayWebhookUrl(gateway, origin);
  const docsUrl = isStripe
    ? "https://dashboard.stripe.com/apikeys"
    : "https://dashboard.razorpay.com/app/keys";

  const handleCopy = async () => {
    if (!webhookUrl) {
      return;
    }

    await navigator.clipboard.writeText(webhookUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <SettingsSection
        title="API Credentials"
        description={`Enter the API keys from your ${isStripe ? "Stripe" : "Razorpay"} dashboard. Keep your secret key private - never expose it publicly.`}
      >
        <div className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => onChange({ ...value, testMode: !value.testMode })}
            className={`relative w-10 h-5 rounded-full transition-colors flex-shrink-0 ${
              value.testMode ? "bg-amber-500" : "bg-[var(--brand-primary)]"
            }`}
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                value.testMode ? "left-0.5" : "left-5"
              }`}
            />
          </button>
          <div>
            <p className="text-xs font-medium text-gray-900 dark:text-white">
              {value.testMode ? "Test Mode" : "Live Mode"}
            </p>
            <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
              {value.testMode
                ? "Using test keys - no real charges processed"
                : "Using live keys - real transactions enabled"}
            </p>
          </div>
          <span
            className={`ml-auto text-[0.625rem] font-medium px-2 py-0.5 rounded-full ${
              value.testMode
                ? "bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400"
                : "bg-green-100 dark:bg-green-950/40 text-green-700 dark:text-green-400"
            }`}
          >
            {value.testMode ? "TEST" : "LIVE"}
          </span>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
              {value.testMode ? "Test" : "Live"}{" "}
              {isStripe ? "Publishable Key" : "Key ID"}
            </Label>
            <Input
              disabled={readOnly}
              placeholder={pkPrefix + "..."}
              value={value.publishable}
              onChange={(e) =>
                onChange({ ...value, publishable: e.target.value })
              }
            />
          </div>
          <div>
            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
              {value.testMode ? "Test" : "Live"}{" "}
              {isStripe ? "Secret Key" : "Key Secret"}
            </Label>
            <div className="relative">
              <Input
                disabled={readOnly}
                type={showSecret ? "text" : "password"}
                placeholder={skPrefix + "..."}
                value={value.secret}
                onChange={(e) => onChange({ ...value, secret: e.target.value })}
                className="pr-10"
              />
              <button
                type="button"
                disabled={readOnly}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-zinc-200 transition-colors"
                onClick={() => setShowSecret((current) => !current)}
              >
                {showSecret ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-3 p-3 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50">
          <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-blue-600 dark:text-blue-400" />
          <p className="text-xs text-blue-700 dark:text-blue-400/80 leading-relaxed flex-1">
            Find your API keys in the{" "}
            <span className="font-semibold">{isStripe ? "Stripe" : "Razorpay"}</span>{" "}
            dashboard under <span className="font-semibold">Developers - API Keys</span>.
          </p>
          <a
            href={docsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-shrink-0 flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline"
          >
            <ExternalLink className="w-3 h-3" />
            Open Dashboard
          </a>
        </div>
      </SettingsSection>

      <Divider />

      <SettingsSection
        title="Webhook Settings"
        description={`Configure webhooks so ${isStripe ? "Stripe" : "Razorpay"} can notify your platform of payment events like charges, refunds, and subscription renewals.`}
      >
        <div>
          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
            Webhook Endpoint URL
          </Label>
          <div className="flex items-center gap-2">
            <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-md border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
              <Webhook className="w-4 h-4 text-gray-400 flex-shrink-0" />
              <span className="text-xs text-gray-700 dark:text-zinc-300 truncate">
                {webhookUrl || "Webhook endpoint is not configured for this gateway yet."}
              </span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={handleCopy}
              disabled={!webhookUrl}
              className="flex-shrink-0 text-xs"
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-1.5">
            {webhookUrl ? (
              <>
                Add this URL to your{" "}
                <span className="capitalize font-medium">
                  {isStripe ? "Stripe" : "Razorpay"}
                </span>{" "}
                webhook configuration.
              </>
            ) : (
              <>
                Backend webhook handling is not configured for{" "}
                <span className="capitalize font-medium">
                  {isStripe ? "Stripe" : "Razorpay"}
                </span>{" "}
                yet.
              </>
            )}
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
              Webhook Signing Secret
            </Label>
            <div className="relative">
              <Input
                disabled={readOnly}
                type={showWebhookSecret ? "text" : "password"}
                placeholder={isStripe ? "whsec_..." : "webhook_secret_..."}
                value={value.webhookSecret}
                onChange={(e) =>
                  onChange({ ...value, webhookSecret: e.target.value })
                }
                className="pr-10"
              />
              <button
                type="button"
                disabled={readOnly}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-zinc-200 transition-colors"
                onClick={() => setShowWebhookSecret((current) => !current)}
              >
                {showWebhookSecret ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      </SettingsSection>

      {value.testMode && (
        <>
          <Divider />
          <div className="px-4 md:px-6 py-4">
            <div className="flex items-start gap-3 p-3 rounded-md bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40">
              <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-amber-600 dark:text-amber-400" />
              <div>
                <p className="text-xs text-amber-900 dark:text-amber-300 font-medium mb-0.5">
                  Test Mode Active
                </p>
                <p className="text-xs text-amber-700 dark:text-amber-400/80 leading-relaxed">
                  No real payments will be processed while{" "}
                  <span className="font-semibold">Test Mode</span> is enabled.
                  Switch to <span className="font-semibold">Live Mode</span> and
                  enter live API keys when ready to accept real transactions.
                </p>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

export function PaymentGatewaySettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const { setCurrencySymbol } = useTheme();
  const canSettingUpdate = can("setting", "update");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const [sharedForm, setSharedForm] = useState<SharedForm>(INITIAL_SHARED_FORM);
  const [stripeForm, setStripeForm] = useState<GatewayForm>(INITIAL_GATEWAY_FORM);
  const [razorpayForm, setRazorpayForm] =
    useState<GatewayForm>(INITIAL_GATEWAY_FORM);

  const applySettingsToForms = useCallback((data: PaymentGatewaySettingsData) => {
    setSharedForm({
      currency: data.defaultCurrency || "INR",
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
      CURRENCY_SYMBOL_BY_CODE[data.defaultCurrency] || data.defaultCurrency;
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
      const symbol =
        CURRENCY_SYMBOL_BY_CODE[data.defaultCurrency] || data.defaultCurrency;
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
    setSharedForm(INITIAL_SHARED_FORM);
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
            description="Set the default currency for all billing and subscription invoices across the platform. This applies to both gateways."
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
            description="The text shown on customers' bank statements next to the charge amount. Keep it clear and recognisable. This applies to both gateways."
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
                  onChange={(e) =>
                    setSharedForm((prev) => ({
                      ...prev,
                      descriptorText: e.target.value.toUpperCase(),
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
                  onChange={(e) =>
                    setSharedForm((prev) => ({
                      ...prev,
                      supportPhone: formatPhoneForInput(e.target.value),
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
                <span className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded flex items-center justify-center bg-[#072654]/10 flex-shrink-0">
                    <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none">
                      <path d="M10 2L4 18h4l2-5 4 5h4L12 2h-2z" fill="#072654" />
                      <path d="M12 2L10 6.5 7.5 12 12 2z" fill="#3395FF" />
                    </svg>
                  </span>
                  Razorpay
                </span>
              </TabsTrigger>

              <TabsTrigger value="stripe" className={tabMid}>
                <span className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded flex items-center justify-center bg-[#635BFF]/10 flex-shrink-0">
                    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none">
                      <path
                        d="M2.68 6.73c0-.53.44-.74 1.16-.74 1.03 0 2.33.32 3.36.87V3.96c-1-.45-1.99-.63-2.96-.63C2.17 3.33.67 4.6.67 6.88c0 3.54 4.88 2.98 4.88 4.5 0 .63-.55.83-1.3.83-1.13 0-2.57-.46-3.7-1.08V14c1.26.54 2.52.77 3.7.77 2.5 0 4.22-1.24 4.22-3.6-.02-3.82-4.79-3.15-4.79-4.44zM10.63.67l-3.24.7-.01 10.64 3.28-.01V.67h-.03zM14.33 4.72l-.22-.05-3.06.65V14h3.28V9.1c.78-1.02 2.09-.83 2.5-.61V5.7c-.43-.22-1.98-.51-2.5-.98z"
                        fill="#635BFF"
                      />
                    </svg>
                  </span>
                  Stripe
                </span>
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
