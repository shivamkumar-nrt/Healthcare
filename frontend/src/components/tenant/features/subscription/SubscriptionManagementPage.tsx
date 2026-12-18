"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { ColumnDef } from "@tanstack/react-table";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { formatCurrencyAmount } from "@/lib/currency-format";
import {
  tenantSubscriptionService,
  type SubscriptionPaymentOrder,
  type TenantSubscriptionInvoiceHistory,
  type TenantSubscriptionManagement,
} from "@/services/tenant-subscription.service";
import { supportTicketsService } from "@/services/support-tickets.service";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import {
  CreditCard,
  Calendar,
  DollarSign,
  Check,
  ArrowLeft,
  ChevronRight,
  Crown,
  Zap,
  Download,
  MoreVertical,
  Plus,
  Star,
  ArrowUpRight,
  AlertTriangle,
  Users,
  HardDrive,
  Sparkles,
  Receipt,
  CheckCircle,
  Edit,
  Trash2,
  Lock,
  Globe,
  Headphones,
  BarChart3,
  MessageCircle,
  Video,
  Smartphone,
} from "lucide-react";
import {
  resolveStatusTone,
  statusToneBadge,
  type StatusTone,
} from "@/lib/status-tone";

type RazorpaySuccessResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayInstance = {
  open: () => void;
  on: (event: "payment.failed", handler: () => void) => void;
};

type RazorpayConstructor = new (options: {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: RazorpaySuccessResponse) => void;
  modal?: { ondismiss?: () => void };
}) => RazorpayInstance;

const billingProfileSchema = z.object({
  billingEmail: z.string().trim().email("Valid billing email is required"),
  companyName: z.string().trim().min(1, "Company name is required").max(160),
  taxId: z.string().trim().max(40).optional().or(z.literal("")),
  billingAddress: z.string().trim().max(255).optional().or(z.literal("")),
});

type BillingProfileFormValues = z.infer<typeof billingProfileSchema>;

const iconByName = {
  "message-circle": MessageCircle,
  video: Video,
  smartphone: Smartphone,
  "bar-chart-3": BarChart3,
  headphones: Headphones,
  globe: Globe,
  lock: Lock,
  "hard-drive": HardDrive,
} as const;

async function loadRazorpayCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if ((window as Window & { Razorpay?: RazorpayConstructor }).Razorpay) {
    return true;
  }
  const existing = document.querySelector<HTMLScriptElement>(
    'script[data-razorpay-checkout="true"]',
  );
  if (existing) {
    return new Promise((resolve) => {
      existing.addEventListener("load", () => resolve(true), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
    });
  }
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpayCheckout = "true";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

async function launchSubscriptionCheckout(input: {
  order: SubscriptionPaymentOrder;
  description: string;
}): Promise<RazorpaySuccessResponse> {
  const loaded = await loadRazorpayCheckoutScript();
  const Razorpay = (window as Window & { Razorpay?: RazorpayConstructor })
    .Razorpay;
  if (!loaded || !Razorpay) {
    throw new Error("Unable to load Razorpay checkout.");
  }
  return new Promise((resolve, reject) => {
    const checkout = new Razorpay({
      key: input.order.keyId,
      amount: input.order.amountPaise,
      currency: input.order.currency,
      name: "Klinivate EMR",
      description: input.description,
      order_id: input.order.orderId,
      modal: { ondismiss: () => reject(new Error("Payment was cancelled.")) },
      handler: resolve,
    });
    checkout.on("payment.failed", () =>
      reject(new Error("Payment failed before verification.")),
    );
    checkout.open();
  });
}

// Card brand colors/logos
const cardBrandStyles: Record<
  string,
  { bg: string; color: string; label: string }
> = {
  visa: { bg: "#1a1f71", color: "#ffffff", label: "VISA" },
  mastercard: { bg: "#eb001b", color: "#ffffff", label: "MC" },
  amex: { bg: "#006fcf", color: "#ffffff", label: "AMEX" },
};
const EMPTY_PLANS: TenantSubscriptionManagement["availablePlans"] = [];
const EMPTY_ADD_ONS: TenantSubscriptionManagement["addOns"] = [];
const EMPTY_PAYMENT_METHODS: TenantSubscriptionManagement["paymentMethods"] =
  [];
const EMPTY_INVOICE_HISTORY: TenantSubscriptionManagement["invoiceHistory"] =
  [];

function getPlanDurationOption(
  plan: TenantSubscriptionManagement["availablePlans"][number],
  durationMonths: number,
) {
  return (
    plan.durationOptions.find(
      (option) => option.durationMonths === durationMonths,
    ) ??
    plan.durationOptions[0] ?? {
      durationMonths: 1,
      pricePerMonth: plan.price,
    }
  );
}

// ─── Component ───

function formatDurationLabel(durationMonths: number): string {
  return durationMonths === 1 ? "month" : `${durationMonths} months`;
}

function formatDurationOptionLabel(durationMonths: number): string {
  return durationMonths === 1 ? "1 Month" : `${durationMonths} Months`;
}

function formatBillingCycleDisplay(billingCycle: string | undefined): {
  totalLabel: string;
  amountSuffix: string;
} {
  const normalizedBillingCycle = billingCycle?.trim().toLowerCase() ?? "";
  const durationMatch = normalizedBillingCycle.match(/^(\d+)\s*months?$/);
  const durationMonths = durationMatch ? Number(durationMatch[1]) : null;

  if (
    normalizedBillingCycle === "yearly" ||
    normalizedBillingCycle === "annual" ||
    normalizedBillingCycle === "annually" ||
    durationMonths === 12
  ) {
    return { totalLabel: "Yearly Total", amountSuffix: "year" };
  }

  if (normalizedBillingCycle === "quarterly" || durationMonths === 3) {
    return { totalLabel: "Quarterly Total", amountSuffix: "quarter" };
  }

  if (normalizedBillingCycle === "monthly" || durationMonths === 1) {
    return { totalLabel: "Monthly Total", amountSuffix: "month" };
  }

  if (durationMonths && Number.isFinite(durationMonths)) {
    return {
      totalLabel: `${durationMonths}-Month Total`,
      amountSuffix: `${durationMonths} months`,
    };
  }

  return { totalLabel: "Subscription Total", amountSuffix: "billing period" };
}

function getPlanDurationOrFirstOption(
  plan: TenantSubscriptionManagement["availablePlans"][number],
  durationMonths: number,
) {
  return (
    plan.durationOptions.find(
      (option) => option.durationMonths === durationMonths,
    ) ??
    plan.durationOptions[0] ?? {
      durationMonths: 1,
      pricePerMonth: plan.price,
    }
  );
}

export function SubscriptionManagementPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  // Contact Sales files a support ticket, which needs support_ticket:create.
  const { can } = useAuth();
  const canContactSales = can("support_ticket", "create");

  const [activeTab, setActiveTab] = useState("overview");
  const [billingCycleToggle, setBillingCycleToggle] = useState<
    "monthly" | "yearly"
  >("monthly");
  const [subscriptionData, setSubscriptionData] =
    useState<TenantSubscriptionManagement | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddCard, setShowAddCard] = useState(false);
  const [cardCheckoutPending, setCardCheckoutPending] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [pendingPlanSelection, setPendingPlanSelection] = useState<{
    planId: string;
    durationMonths: number;
  } | null>(null);
  const billingForm = useForm<BillingProfileFormValues>({
    resolver: zodResolver(billingProfileSchema),
    defaultValues: {
      billingEmail: "",
      companyName: "",
      taxId: "",
      billingAddress: "",
    },
  });

  const loadSubscription = useCallback(async () => {
    try {
      setIsLoading(true);
      const data = await tenantSubscriptionService.getManagement();
      setSubscriptionData(data);
      billingForm.reset({
        billingEmail: data.billingProfile.billingEmail,
        companyName: data.billingProfile.companyName,
        taxId: data.billingProfile.taxId ?? "",
        billingAddress: data.billingProfile.billingAddress ?? "",
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to load subscription",
      );
    } finally {
      setIsLoading(false);
    }
  }, [billingForm]);

  useEffect(() => {
    void loadSubscription();
  }, [loadSubscription]);

  const currentSubscription = subscriptionData?.currentSubscription;
  const availablePlans = subscriptionData?.availablePlans ?? EMPTY_PLANS;
  const addOns = subscriptionData?.addOns ?? EMPTY_ADD_ONS;
  const paymentMethods =
    subscriptionData?.paymentMethods ?? EMPTY_PAYMENT_METHODS;
  const invoiceHistory =
    subscriptionData?.invoiceHistory ?? EMPTY_INVOICE_HISTORY;
  const billingCurrency = currentSubscription?.currency ?? "INR";
  const billingCycleDisplay = formatBillingCycleDisplay(
    currentSubscription?.billingCycle,
  );

  // Calculate totals
  const activeAddOns = addOns.filter((a) => a.enabled);
  const addOnsTotal = subscriptionData?.totals.addOnsTotal ?? 0;
  const monthlyTotal = subscriptionData?.totals.monthlyTotal ?? 0;
  const availableDurationMonths = useMemo(
    () =>
      Array.from(
        new Set(
          availablePlans.flatMap((plan) =>
            plan.durationOptions.map((option) => option.durationMonths),
          ),
        ),
      ).sort((first, second) => first - second),
    [availablePlans],
  );
  const hasMonthlyPlans = availableDurationMonths.includes(1);
  const hasYearlyPlans = availableDurationMonths.includes(12);
  const showBillingCycleToggle = hasMonthlyPlans && hasYearlyPlans;
  const selectedDurationMonths =
    billingCycleToggle === "yearly" && hasYearlyPlans
      ? 12
      : hasMonthlyPlans
        ? 1
        : (availableDurationMonths[0] ?? 1);

  useEffect(() => {
    if (billingCycleToggle === "yearly" && !hasYearlyPlans) {
      setBillingCycleToggle("monthly");
    }
  }, [billingCycleToggle, hasYearlyPlans]);

  const daysUntilRenewal = useMemo(() => {
    if (!currentSubscription) return 0;
    const end = new Date(currentSubscription.nextBillingDate);
    const now = new Date();
    return Math.max(
      0,
      Math.ceil((end.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)),
    );
  }, [currentSubscription]);

  const handleContactSales = useCallback(async () => {
    try {
      const ticket = await supportTicketsService.createTicket({
        subject: "Sales contact requested for subscription upgrade",
        category: "billing",
        priority: "medium",
        description: [
          "A tenant user requested sales contact from the Subscription page.",
          currentSubscription
            ? `Current plan: ${currentSubscription.planName}`
            : "Current plan: No active subscription",
          `Available plans shown: ${availablePlans.map((plan) => plan.name).join(", ") || "None"}`,
        ].join("\n"),
      });
      toast.success(`Sales request created as ${ticket.ticketNumber}`);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to contact sales",
      );
    }
  }, [availablePlans, currentSubscription]);

  const toggleAddOn = async (addon: (typeof addOns)[number]) => {
    try {
      const data = await tenantSubscriptionService.toggleAddOn(
        addon.slug,
        !addon.enabled,
      );
      setSubscriptionData(data);
      toast.success(
        `${addon.name} add-on ${addon.enabled ? "deactivated" : "activated"}`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to update add-on",
      );
    }
  };

  // Invoice columns
  const invoiceColumns: ColumnDef<TenantSubscriptionInvoiceHistory>[] = [
    {
      accessorKey: "number",
      header: "Invoice",
      cell: ({ row }) => (
        <span
          className="text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 500 }}
        >
          {row.original.number}
        </span>
      ),
    },
    {
      accessorKey: "date",
      header: "Date",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {row.original.date}
        </span>
      ),
    },
    {
      accessorKey: "description",
      header: "Description",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {row.original.description}
        </span>
      ),
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => (
        <span
          className="text-sm text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {row.original.amount}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const s = row.original.status;
        const tones: Record<string, StatusTone> = {
          paid: "success",
          pending: "warning",
          failed: "danger",
          refunded: "info",
        };
        return (
          <Badge
            variant="secondary"
            className={statusToneBadge(resolveStatusTone(s, tones))}
          >
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </Badge>
        );
      },
    },
    {
      id: "actions",
      header: "",
      size: 40,
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            window.open(
              tenantSubscriptionService.getInvoicePdfUrl(row.original.id),
              "_blank",
              "noopener,noreferrer",
            );
          }}
        >
          <Download className="w-4 h-4 mr-1" /> Download
        </Button>
      ),
    },
  ];

  const handleCancelSubscription = async () => {
    try {
      const data = await tenantSubscriptionService.cancelAtPeriodEnd();
      setSubscriptionData(data);
      setShowCancelConfirm(false);
      toast.success("Subscription will be cancelled at period end");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to cancel subscription",
      );
    }
  };

  const handlePlanChange = async (planId: string, durationMonths: number) => {
    try {
      const order = await tenantSubscriptionService.createPlanChangeOrder({
        planId,
        durationMonths,
      });
      const payment = await launchSubscriptionCheckout({
        order,
        description: "Subscription plan change",
      });
      const data = await tenantSubscriptionService.verifyPlanChange({
        planId,
        durationMonths,
        razorpayOrderId: payment.razorpay_order_id,
        razorpayPaymentId: payment.razorpay_payment_id,
        razorpaySignature: payment.razorpay_signature,
        paymentMethod: "razorpay",
      });
      setSubscriptionData(data);
      setPendingPlanSelection(null);
      toast.success("Subscription plan updated");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to change plan",
      );
    }
  };

  const handleSelectPlanForSummary = (
    plan: TenantSubscriptionManagement["availablePlans"][number],
  ) => {
    const durationOption = getPlanDurationOrFirstOption(
      plan,
      selectedDurationMonths,
    );
    setPendingPlanSelection({
      planId: plan.id,
      durationMonths: durationOption.durationMonths,
    });
  };

  const renderPlanFlowSteps = (step: "plans" | "review") => {
    const steps = [
      { key: "plans", label: "Choose Plan" },
      { key: "review", label: "Review" },
      { key: "payment", label: "Payment" },
    ] as const;
    const activeIndex = step === "plans" ? 0 : 1;

    return (
      <div className="flex items-center justify-center mb-6">
        {steps.map((item, index) => {
          const isComplete = index < activeIndex;
          const isActive = index === activeIndex;
          return (
            <div key={item.key} className="flex items-center">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center text-xs ${
                  isComplete || isActive
                    ? "bg-[var(--brand-primary)] text-white"
                    : "bg-gray-100 dark:bg-zinc-900 text-gray-500 dark:text-zinc-500"
                }`}
                style={{ fontWeight: 600 }}
              >
                {isComplete ? <Check className="w-4 h-4" /> : index + 1}
              </div>
              <span
                className={`hidden sm:inline text-xs ml-2 ${
                  isActive
                    ? "text-gray-900 dark:text-white"
                    : "text-gray-500 dark:text-zinc-500"
                }`}
                style={isActive ? { fontWeight: 600 } : {}}
              >
                {item.label}
              </span>
              {index < steps.length - 1 ? (
                <div
                  className={`w-12 sm:w-20 h-px mx-2 ${
                    index < activeIndex
                      ? "bg-[var(--brand-primary)]"
                      : "bg-gray-200 dark:bg-zinc-800"
                  }`}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    );
  };

  const renderPlanReviewStep = (mode: "purchase" | "manage") => {
    if (!pendingPlanSelection) {
      return null;
    }

    const plan = availablePlans.find(
      (item) => item.id === pendingPlanSelection.planId,
    );
    if (!plan) {
      return null;
    }

    const selectedOption = getPlanDurationOrFirstOption(
      plan,
      pendingPlanSelection.durationMonths,
    );
    const subtotal = selectedOption.pricePerMonth;
    const tax = Number((subtotal * 0.18).toFixed(2));
    const total = Number((subtotal + tax).toFixed(2));
    const isDowngrade =
      mode === "manage" &&
      !!currentSubscription &&
      selectedOption.pricePerMonth < currentSubscription.amount;

    return (
      <>
        {renderPlanFlowSteps("review")}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4">
            <div className="flex items-start gap-3 mb-5">
              <div
                className="w-10 h-10 rounded-lg flex items-center justify-center text-white text-sm shrink-0"
                style={{ backgroundColor: plan.color, fontWeight: 700 }}
              >
                {plan.name[0]}
              </div>
              <div className="min-w-0">
                <h3
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {plan.name} Plan
                </h3>
                <p className="text-sm text-gray-600 dark:text-zinc-400 mt-0.5">
                  {plan.description}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                  Choose Billing Duration
                </Label>
                <Select
                  value={String(selectedOption.durationMonths)}
                  onValueChange={(value) =>
                    setPendingPlanSelection({
                      planId: plan.id,
                      durationMonths: Number(value),
                    })
                  }
                >
                  <SelectTrigger className="w-full h-9 text-sm bg-white dark:bg-black">
                    <SelectValue placeholder="Select duration" />
                  </SelectTrigger>
                  <SelectContent>
                    {plan.durationOptions.map((option) => (
                      <SelectItem
                        key={option.durationMonths}
                        value={String(option.durationMonths)}
                      >
                        {formatDurationOptionLabel(option.durationMonths)} -{" "}
                        {formatCurrencyAmount(
                          option.pricePerMonth,
                          billingCurrency,
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 p-3">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="text-gray-600 dark:text-zinc-400">
                    Users
                  </span>
                  <span
                    className="text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {plan.users === 0 ? "Unlimited" : plan.users}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-gray-600 dark:text-zinc-400">
                    Storage
                  </span>
                  <span
                    className="text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {plan.storage}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-5">
              <p
                className="text-xs text-gray-700 dark:text-zinc-300 mb-2"
                style={{ fontWeight: 600 }}
              >
                Included Features
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {plan.features.slice(0, 6).map((feature) => (
                  <div key={feature} className="flex items-start gap-2 text-xs">
                    <Check className="w-3.5 h-3.5 text-green-500 shrink-0 mt-0.5" />
                    <span className="text-gray-600 dark:text-zinc-400">
                      {feature}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 p-4 space-y-3">
            <h4
              className="text-sm text-gray-900 dark:text-white mb-2"
              style={{ fontWeight: 600 }}
            >
              Order Summary
            </h4>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-600 dark:text-zinc-400">
                {plan.name} Plan
              </span>
              <span
                className="text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {formatCurrencyAmount(
                  selectedOption.pricePerMonth,
                  billingCurrency,
                )}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-600 dark:text-zinc-400">Duration</span>
              <span
                className="text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {formatDurationOptionLabel(selectedOption.durationMonths)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-600 dark:text-zinc-400">Subtotal</span>
              <span
                className="text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {formatCurrencyAmount(subtotal, billingCurrency)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-gray-600 dark:text-zinc-400">
                Tax (18%)
              </span>
              <span
                className="text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {formatCurrencyAmount(tax, billingCurrency)}
              </span>
            </div>
            <div className="border-t border-gray-200 dark:border-zinc-800 pt-2 flex items-center justify-between">
              <span
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Total
              </span>
              <span
                className="text-lg text-[var(--brand-primary)]"
                style={{ fontWeight: 700 }}
              >
                {formatCurrencyAmount(total, billingCurrency)}
              </span>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPendingPlanSelection(null)}
              >
                <ArrowLeft className="w-4 h-4 mr-1" /> Back
              </Button>
              <Button
                className="flex-1 bg-[var(--brand-primary)] hover:bg-[#1e7fa3] text-white"
                size="sm"
                onClick={() =>
                  handlePlanChange(plan.id, selectedOption.durationMonths)
                }
              >
                <Zap className="w-4 h-4 mr-1" />
                {mode === "purchase"
                  ? "Proceed to Payment"
                  : isDowngrade
                    ? "Confirm Downgrade"
                    : "Proceed to Payment"}
              </Button>
            </div>
          </div>
        </div>
      </>
    );
  };

  const handleBillingProfileSubmit = async (
    values: BillingProfileFormValues,
  ) => {
    try {
      const data = await tenantSubscriptionService.updateBillingProfile({
        billingEmail: values.billingEmail,
        companyName: values.companyName,
        taxId: values.taxId || null,
        billingAddress: values.billingAddress || null,
      });
      setSubscriptionData(data);
      toast.success("Billing information updated");
    } catch (error) {
      billingForm.setError("billingEmail", {
        type: "server",
        message:
          error instanceof Error
            ? error.message
            : "Unable to update billing information",
      });
    }
  };

  // The card is typed only into Razorpay's checkout window, never on this page.
  const handleAddPaymentMethod = async () => {
    if (cardCheckoutPending) return;
    setCardCheckoutPending(true);
    try {
      const order =
        await tenantSubscriptionService.createPaymentMethodSetupOrder();
      const payment = await launchSubscriptionCheckout({
        order,
        description: "Subscription payment method setup",
      });
      const data = await tenantSubscriptionService.verifyPaymentMethod({
        razorpayOrderId: payment.razorpay_order_id,
        razorpayPaymentId: payment.razorpay_payment_id,
        razorpaySignature: payment.razorpay_signature,
        type: "razorpay",
        brand: "Razorpay",
      });
      setSubscriptionData(data);
      setShowAddCard(false);
      toast.success("New payment method added successfully");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to add payment method",
      );
    } finally {
      setCardCheckoutPending(false);
    }
  };

  // Verifies the new card through the same checkout, then the server swaps it
  // in for `method` (default flag carried over, old card removed) in one go.
  // A dismissed or failed checkout throws before the replace call is made.
  const handleReplacePaymentMethod = async (
    method: TenantSubscriptionManagement["paymentMethods"][number],
  ) => {
    if (cardCheckoutPending) return;
    setCardCheckoutPending(true);
    try {
      const order =
        await tenantSubscriptionService.createPaymentMethodSetupOrder();
      const payment = await launchSubscriptionCheckout({
        order,
        description: "Replace subscription payment method",
      });
      const data = await tenantSubscriptionService.replacePaymentMethod(
        method.id,
        {
          razorpayOrderId: payment.razorpay_order_id,
          razorpayPaymentId: payment.razorpay_payment_id,
          razorpaySignature: payment.razorpay_signature,
          type: "razorpay",
          brand: "Razorpay",
        },
      );
      setSubscriptionData(data);
      toast.success(`${method.brand} ****${method.last4 ?? "----"} replaced`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to replace card",
      );
    } finally {
      setCardCheckoutPending(false);
    }
  };

  const renderPlanCards = (mode: "purchase" | "manage") => (
    <>
      {pendingPlanSelection ? (
        renderPlanReviewStep(mode)
      ) : (
        <>
          {renderPlanFlowSteps("plans")}
          {showBillingCycleToggle && (
            <div className="flex items-center justify-center gap-3 mb-6">
              <span
                className={`text-sm ${billingCycleToggle === "monthly" ? "text-gray-900 dark:text-white" : "text-gray-400 dark:text-zinc-500"}`}
                style={
                  billingCycleToggle === "monthly" ? { fontWeight: 500 } : {}
                }
              >
                Monthly
              </span>
              <Switch
                checked={billingCycleToggle === "yearly"}
                onCheckedChange={(value) =>
                  setBillingCycleToggle(value ? "yearly" : "monthly")
                }
              />
              <span
                className={`text-sm ${billingCycleToggle === "yearly" ? "text-gray-900 dark:text-white" : "text-gray-400 dark:text-zinc-500"}`}
                style={
                  billingCycleToggle === "yearly" ? { fontWeight: 500 } : {}
                }
              >
                Yearly
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {availablePlans.map((plan) => {
              const isCurrent = currentSubscription?.planId === plan.id;
              const durationOption = getPlanDurationOption(
                plan,
                selectedDurationMonths,
              );
              const hasSelectedDuration = plan.durationOptions.some(
                (option) => option.durationMonths === selectedDurationMonths,
              );
              const isDowngrade =
                mode === "manage" &&
                !!currentSubscription &&
                durationOption.pricePerMonth < currentSubscription.amount;
              const price = durationOption.pricePerMonth;
              const durationMonths = durationOption.durationMonths;
              return (
                <div
                  key={plan.id}
                  className={`relative p-4 rounded-lg border transition-colors ${
                    isCurrent
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 dark:bg-[var(--brand-primary)]/5 ring-1 ring-[var(--brand-primary)]"
                      : plan.highlighted
                        ? "border-gray-300 dark:border-zinc-600"
                        : "border-gray-200 dark:border-zinc-800"
                  }`}
                >
                  {isCurrent && (
                    <Badge className="absolute -top-2.5 left-4 bg-[var(--brand-primary)] text-white border-0 text-[0.625rem]">
                      Current Plan
                    </Badge>
                  )}
                  {plan.highlighted && !isCurrent && (
                    <Badge className="absolute -top-2.5 left-4 bg-gray-900 dark:bg-zinc-100 text-white dark:text-black border-0 text-[0.625rem]">
                      <Star className="w-3 h-3 mr-0.5" /> Most Popular
                    </Badge>
                  )}

                  <div className="mb-4">
                    <div className="flex items-center gap-2 mb-1">
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-sm"
                        style={{ backgroundColor: plan.color, fontWeight: 700 }}
                      >
                        {plan.name[0]}
                      </div>
                      <h3
                        className="text-lg text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {plan.name}
                      </h3>
                    </div>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1">
                      {plan.description}
                    </p>
                  </div>

                  <div className="mb-4">
                    <div className="flex items-baseline gap-1">
                      <span
                        className="text-3xl text-gray-900 dark:text-white"
                        style={{ fontWeight: 700 }}
                      >
                        {formatCurrencyAmount(price, billingCurrency)}
                      </span>
                      <span className="text-sm text-gray-400 dark:text-zinc-500">
                        /{formatDurationLabel(durationMonths)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 mb-4 text-xs text-gray-600 dark:text-zinc-400">
                    <span className="flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      {plan.users === 0 ? "Unlimited" : plan.users} users
                    </span>
                    <span className="flex items-center gap-1">
                      <HardDrive className="w-3 h-3" />
                      {plan.storage}
                    </span>
                  </div>

                  <div className="space-y-2 mb-4">
                    {plan.features.slice(0, 5).map((feature) => (
                      <div
                        key={feature}
                        className="flex items-start gap-2 text-xs"
                      >
                        <Check className="w-3.5 h-3.5 text-green-500 shrink-0 mt-0.5" />
                        <span className="text-gray-600 dark:text-zinc-400">
                          {feature}
                        </span>
                      </div>
                    ))}
                  </div>

                  {isCurrent ? (
                    <Button disabled className="w-full" size="sm">
                      <CheckCircle className="w-4 h-4 mr-1" /> Current Plan
                    </Button>
                  ) : !hasSelectedDuration ? (
                    <Button
                      disabled
                      variant="outline"
                      className="w-full"
                      size="sm"
                    >
                      Not Available
                    </Button>
                  ) : isDowngrade ? (
                    <Button
                      variant="outline"
                      className="w-full"
                      size="sm"
                      onClick={() => handleSelectPlanForSummary(plan)}
                    >
                      Downgrade
                    </Button>
                  ) : (
                    <Button
                      className="w-full bg-[var(--brand-primary)] hover:bg-[#1e7fa3] text-white"
                      size="sm"
                      onClick={() => handleSelectPlanForSummary(plan)}
                    >
                      <Zap className="w-4 h-4 mr-1" />
                      {mode === "purchase" ? "Purchase Plan" : "Upgrade"}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );

  if (isLoading || !subscriptionData) {
    return (
      <>
        <PageHeader
          title="Subscription"
          breadcrumbs={[{ label: "Settings" }, { label: "Subscription" }]}
          actions={
            canContactSales
              ? [
                  {
                    label: "Contact Sales",
                    icon: Headphones,
                    onClick: handleContactSales,
                    variant: "outline" as const,
                  },
                ]
              : []
          }
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
        <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-6">
            <p className="text-sm text-gray-600 dark:text-zinc-400">
              Loading subscription...
            </p>
          </div>
        </div>
      </>
    );
  }

  if (!currentSubscription) {
    return (
      <div className="min-h-screen bg-white dark:bg-black">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
          <div className="mb-6 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div>
              <h1
                className="text-xl text-gray-900 dark:text-white"
                style={{ fontWeight: 700 }}
              >
                No active subscription found.
              </h1>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mt-1">
                Purchase a plan to unlock dashboard access.
              </p>
            </div>
          </div>
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
            <div className="px-4 md:px-6 py-4 md:py-6">
              {renderPlanCards("purchase")}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title="Subscription"
        breadcrumbs={[{ label: "Settings" }, { label: "Subscription" }]}
        actions={
          canContactSales
            ? [
                {
                  label: "Contact Sales",
                  icon: Headphones,
                  onClick: handleContactSales,
                  variant: "outline" as const,
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <Tabs
            value={activeTab}
            onValueChange={setActiveTab}
            className="w-full"
          >
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <TabsTrigger
                value="overview"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
              >
                Overview
              </TabsTrigger>
              <TabsTrigger
                value="plans"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Plans & Upgrade
              </TabsTrigger>
              <TabsTrigger
                value="addons"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Add-ons
              </TabsTrigger>
              <TabsTrigger
                value="payment"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Payment Methods
              </TabsTrigger>
              <TabsTrigger
                value="history"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:last:border-r-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Billing History
              </TabsTrigger>
            </TabsList>

            {/* ═══════ OVERVIEW TAB ═══════ */}
            <TabsContent value="overview" className="mt-0 p-0">
              {/* Current Plan Banner */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div
                      className="w-14 h-14 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: "#3b82f6" }}
                    >
                      <Crown className="w-7 h-7" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <h2
                          className="text-lg text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {currentSubscription.planName} Plan
                        </h2>
                        <Badge className="bg-green-500/10 text-green-600 dark:text-green-400 border-0">
                          <CheckCircle className="w-3 h-3 mr-1" /> Active
                        </Badge>
                      </div>
                      <p className="text-sm text-gray-600 dark:text-zinc-400">
                        {formatCurrencyAmount(
                          currentSubscription.amount,
                          billingCurrency,
                        )}
                        /{billingCycleDisplay.amountSuffix} &middot; Renews on{" "}
                        <span style={{ fontWeight: 500 }}>
                          {currentSubscription.nextBillingDate}
                        </span>
                        {daysUntilRenewal > 0 && (
                          <span className="text-xs text-gray-400 dark:text-zinc-500 ml-1">
                            ({daysUntilRenewal} day
                            {daysUntilRenewal !== 1 ? "s" : ""} left)
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-sm"
                      onClick={() => setActiveTab("plans")}
                    >
                      <ArrowUpRight className="w-4 h-4 mr-1" /> Upgrade Plan
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-sm text-red-600 dark:text-red-400 border-red-200 dark:border-red-900 hover:bg-red-50 dark:hover:bg-red-950"
                      onClick={() => setShowCancelConfirm(true)}
                    >
                      Cancel Subscription
                    </Button>
                  </div>
                </div>
              </div>

              {/* Stats Cards */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        {billingCycleDisplay.totalLabel}
                      </span>
                    </div>
                    <p
                      className="text-2xl text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {formatCurrencyAmount(monthlyTotal, billingCurrency)}
                    </p>
                    <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                      Plan:{" "}
                      {formatCurrencyAmount(
                        currentSubscription.amount,
                        billingCurrency,
                      )}{" "}
                      + Add-ons:{" "}
                      {formatCurrencyAmount(addOnsTotal, billingCurrency)}
                    </p>
                  </div>

                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Team Members
                      </span>
                    </div>
                    <p
                      className="text-2xl text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {currentSubscription.usersUsed}/
                      {currentSubscription.usersLimit}
                    </p>
                    <div className="mt-2 h-1.5 bg-gray-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[var(--brand-primary)] rounded-full"
                        style={{
                          width: `${currentSubscription.usersLimit > 0 ? (currentSubscription.usersUsed / currentSubscription.usersLimit) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-2">
                      <HardDrive className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Storage Used
                      </span>
                    </div>
                    <p
                      className="text-2xl text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {currentSubscription.storageUsed}
                    </p>
                    <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                      of {currentSubscription.storageLimit}
                    </p>
                    <div className="mt-2 h-1.5 bg-gray-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${currentSubscription.storagePercent > 80 ? "bg-red-500" : currentSubscription.storagePercent > 60 ? "bg-yellow-500" : "bg-green-500"}`}
                        style={{
                          width: `${currentSubscription.storagePercent}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Info Sections */}
              <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-gray-200 dark:divide-zinc-800">
                {/* Active Add-ons Summary */}
                <div className="px-4 md:px-6 py-4 md:py-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Active Add-ons
                    </h3>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs text-[var(--brand-primary)]"
                      onClick={() => setActiveTab("addons")}
                    >
                      Manage <ChevronRight className="w-3 h-3 ml-1" />
                    </Button>
                  </div>
                  <div className="space-y-3">
                    {activeAddOns.length === 0 ? (
                      <p className="text-sm text-gray-400 dark:text-zinc-500">
                        No active add-ons
                      </p>
                    ) : (
                      activeAddOns.map((addon) => {
                        const Icon =
                          iconByName[addon.icon as keyof typeof iconByName] ??
                          Sparkles;
                        return (
                          <div
                            key={addon.id}
                            className="flex items-center justify-between"
                          >
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                                <Icon className="w-4 h-4 text-[var(--brand-primary)]" />
                              </div>
                              <div>
                                <p
                                  className="text-sm text-gray-900 dark:text-white"
                                  style={{ fontWeight: 500 }}
                                >
                                  {addon.name}
                                </p>
                                {addon.usage && (
                                  <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                                    {addon.usage}
                                  </p>
                                )}
                              </div>
                            </div>
                            <span
                              className="text-sm text-gray-900 dark:text-white"
                              style={{ fontWeight: 500 }}
                            >
                              {formatCurrencyAmount(
                                addon.price,
                                billingCurrency,
                              )}
                              /mo
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Payment Method Summary */}
                <div className="px-4 md:px-6 py-4 md:py-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Payment Method
                    </h3>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs text-[var(--brand-primary)]"
                      onClick={() => setActiveTab("payment")}
                    >
                      Manage <ChevronRight className="w-3 h-3 ml-1" />
                    </Button>
                  </div>
                  {paymentMethods
                    .filter((pm) => pm.isDefault)
                    .map((pm) => {
                      const brandStyle = cardBrandStyles[
                        pm.type.toLowerCase()
                      ] || { bg: "#6b7280", color: "#fff", label: "CARD" };
                      return (
                        <div
                          key={pm.id}
                          className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900"
                        >
                          <div
                            className="w-12 h-8 rounded-lg flex items-center justify-center text-[0.625rem] shrink-0"
                            style={{
                              backgroundColor: brandStyle.bg,
                              color: brandStyle.color,
                              fontWeight: 700,
                              letterSpacing: "0.05em",
                            }}
                          >
                            {brandStyle.label}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p
                              className="text-sm text-gray-900 dark:text-white"
                              style={{ fontWeight: 500 }}
                            >
                              {pm.brand} ending in {pm.last4 ?? "----"}
                            </p>
                            <p className="text-xs text-gray-400 dark:text-zinc-500">
                              {pm.expMonth && pm.expYear
                                ? `Expires ${pm.expMonth.toString().padStart(2, "0")}/${pm.expYear}`
                                : "Razorpay verified"}
                            </p>
                          </div>
                          <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-0 text-[0.625rem]">
                            Default
                          </Badge>
                        </div>
                      );
                    })}
                  <div className="mt-3 p-3 rounded-lg border border-gray-100 dark:border-zinc-800">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-600 dark:text-zinc-400">
                        Next charge
                      </span>
                      <span
                        className="text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {formatCurrencyAmount(monthlyTotal, billingCurrency)} on{" "}
                        {new Date(
                          currentSubscription.nextBillingDate,
                        ).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Cancel Confirmation */}
              {showCancelConfirm && (
                <div className="px-4 md:px-6 py-4 md:py-6 border-t border-gray-200 dark:border-zinc-800">
                  <div className="p-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30">
                    <div className="flex items-start gap-3">
                      <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                      <div className="flex-1">
                        <h4
                          className="text-sm text-red-700 dark:text-red-400"
                          style={{ fontWeight: 600 }}
                        >
                          Cancel Subscription?
                        </h4>
                        <p className="text-xs text-red-600 dark:text-red-400/80 mt-1">
                          Your subscription will remain active until{" "}
                          {currentSubscription.currentPeriodEnd}. After that,
                          you&apos;ll lose access to{" "}
                          {currentSubscription.planName} features and your data
                          will be retained for 30 days.
                        </p>
                        <div className="flex items-center gap-2 mt-3">
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-red-600 border-red-300 hover:bg-red-100 dark:text-red-400 dark:border-red-800 dark:hover:bg-red-950"
                            onClick={handleCancelSubscription}
                          >
                            Yes, Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setShowCancelConfirm(false)}
                          >
                            Keep Subscription
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </TabsContent>

            {/* ═══════ PLANS & UPGRADE TAB ═══════ */}
            <TabsContent value="plans" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                {renderPlanCards("manage")}
              </div>
            </TabsContent>

            {/* ═══════ ADD-ONS TAB ═══════ */}
            <TabsContent value="addons" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                {/* Add-ons Summary */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                  <div>
                    <h3
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Manage Add-ons
                    </h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                      {activeAddOns.length} active add-on
                      {activeAddOns.length !== 1 ? "s" : ""} &middot;{" "}
                      {formatCurrencyAmount(addOnsTotal, billingCurrency)}/month
                      total
                    </p>
                  </div>
                </div>

                {/* Add-ons List */}
                <div className="space-y-3">
                  {addOns.map((addon) => {
                    const Icon =
                      iconByName[addon.icon as keyof typeof iconByName] ??
                      Sparkles;
                    const isEnabled = addon.enabled;
                    return (
                      <div
                        key={addon.id}
                        className={`rounded-lg border transition-colors ${
                          isEnabled
                            ? "border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/[0.03]"
                            : "border-gray-200 dark:border-zinc-800"
                        }`}
                      >
                        {/* Header */}
                        <div className="flex items-center justify-between p-4">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                                isEnabled
                                  ? "bg-[var(--brand-primary)]/10"
                                  : "bg-gray-100 dark:bg-zinc-800"
                              }`}
                            >
                              <Icon
                                className={`w-5 h-5 ${isEnabled ? "text-[var(--brand-primary)]" : "text-gray-400 dark:text-zinc-500"}`}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <p
                                  className="text-sm text-gray-900 dark:text-white"
                                  style={{ fontWeight: 500 }}
                                >
                                  {addon.name}
                                </p>
                                <Badge
                                  variant="secondary"
                                  className="bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 border-0 text-[0.625rem]"
                                >
                                  {addon.category}
                                </Badge>
                              </div>
                              <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                                {addon.description}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-4 shrink-0 ml-3">
                            <div className="text-right hidden sm:block">
                              <p
                                className="text-sm text-gray-900 dark:text-white"
                                style={{ fontWeight: 600 }}
                              >
                                {formatCurrencyAmount(
                                  addon.price,
                                  billingCurrency,
                                )}
                              </p>
                              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                per month
                              </p>
                            </div>
                            <Switch
                              checked={isEnabled}
                              onCheckedChange={() => toggleAddOn(addon)}
                            />
                          </div>
                        </div>

                        {/* Usage info (only when active) */}
                        {isEnabled && addon.usage && (
                          <div className="px-4 pb-4 pt-0">
                            <div className="ml-[52px] p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                              <div className="flex items-center justify-between text-xs mb-1.5">
                                <span className="text-gray-600 dark:text-zinc-400">
                                  Usage
                                </span>
                                <span
                                  className="text-gray-900 dark:text-white"
                                  style={{ fontWeight: 500 }}
                                >
                                  {addon.usage}
                                </span>
                              </div>
                              {addon.usagePercent > 0 &&
                                addon.usagePercent < 100 && (
                                  <div className="h-1.5 bg-gray-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${addon.usagePercent > 80 ? "bg-red-500" : addon.usagePercent > 60 ? "bg-yellow-500" : "bg-[var(--brand-primary)]"}`}
                                      style={{
                                        width: `${addon.usagePercent}%`,
                                      }}
                                    />
                                  </div>
                                )}
                            </div>
                          </div>
                        )}

                        {/* Mobile price (visible on small screens) */}
                        {!isEnabled && (
                          <div className="px-4 pb-3 sm:hidden">
                            <p className="text-sm text-gray-600 dark:text-zinc-400 ml-[52px]">
                              {formatCurrencyAmount(
                                addon.price,
                                billingCurrency,
                              )}
                              /month
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Total */}
                <div className="mt-5 p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                  <div className="flex items-center justify-between">
                    <div>
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        Add-ons Total
                      </p>
                      <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                        Charged with your monthly subscription
                      </p>
                    </div>
                    <div className="text-right">
                      <p
                        className="text-xl text-gray-900 dark:text-white"
                        style={{ fontWeight: 700 }}
                      >
                        {formatCurrencyAmount(addOnsTotal, billingCurrency)}
                      </p>
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        per month
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* ═══════ PAYMENT METHODS TAB ═══════ */}
            <TabsContent value="payment" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h3
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Payment Methods
                    </h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                      Manage your payment cards and billing preferences
                    </p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => setShowAddCard(!showAddCard)}
                  >
                    <Plus className="w-4 h-4 mr-1" /> Add Card
                  </Button>
                </div>

                {/* Existing Cards */}
                <div className="space-y-3 mb-5">
                  {paymentMethods.map((pm) => {
                    const brandStyle = cardBrandStyles[
                      pm.type.toLowerCase()
                    ] || { bg: "#6b7280", color: "#fff", label: "CARD" };
                    return (
                      <div
                        key={pm.id}
                        className={`p-4 rounded-lg border transition-colors ${
                          pm.isDefault
                            ? "border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/[0.03]"
                            : "border-gray-200 dark:border-zinc-800"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div
                              className="w-14 h-10 rounded-lg flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: brandStyle.bg,
                                color: brandStyle.color,
                                fontWeight: 700,
                                fontSize: "11px",
                                letterSpacing: "0.05em",
                              }}
                            >
                              {brandStyle.label}
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <p
                                  className="text-sm text-gray-900 dark:text-white"
                                  style={{ fontWeight: 500 }}
                                >
                                  {pm.brand} &middot;&middot;&middot;&middot;{" "}
                                  {pm.last4 ?? "----"}
                                </p>
                                {pm.isDefault && (
                                  <Badge className="bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] border-0 text-[0.625rem]">
                                    Default
                                  </Badge>
                                )}
                              </div>
                              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                                {pm.holderName ?? "Saved payment method"}{" "}
                                &middot;{" "}
                                {pm.expMonth && pm.expYear
                                  ? `Expires ${pm.expMonth.toString().padStart(2, "0")}/${pm.expYear}`
                                  : "Razorpay verified"}
                              </p>
                            </div>
                          </div>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-gray-400 dark:text-zinc-500"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              align="end"
                              className="w-44 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
                            >
                              {!pm.isDefault && (
                                <DropdownMenuItem
                                  className="text-sm text-gray-700 dark:text-zinc-300"
                                  onClick={async () => {
                                    try {
                                      const data =
                                        await tenantSubscriptionService.setDefaultPaymentMethod(
                                          pm.id,
                                        );
                                      setSubscriptionData(data);
                                      toast.success(
                                        `${pm.brand} ****${pm.last4 ?? "----"} set as default`,
                                      );
                                    } catch (error) {
                                      toast.error(
                                        error instanceof Error
                                          ? error.message
                                          : "Unable to update payment method",
                                      );
                                    }
                                  }}
                                >
                                  <CheckCircle className="w-4 h-4 mr-2" /> Set
                                  as Default
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem
                                className="text-sm text-gray-700 dark:text-zinc-300"
                                disabled={cardCheckoutPending}
                                onClick={() => handleReplacePaymentMethod(pm)}
                              >
                                <Edit className="w-4 h-4 mr-2" /> Replace card
                              </DropdownMenuItem>
                              <DropdownMenuSeparator className="bg-gray-200 dark:bg-zinc-800" />
                              <DropdownMenuItem
                                className="text-sm text-red-600 dark:text-red-400"
                                onClick={async () => {
                                  if (pm.isDefault) {
                                    toast.error(
                                      "Cannot remove default payment method",
                                    );
                                    return;
                                  }
                                  const confirmed = await confirmAction({
                                    title: `Remove ${pm.brand} ****${pm.last4 ?? "----"}?`,
                                    description:
                                      "This card will no longer be available for subscription payments. This cannot be undone.",
                                    confirmLabel: "Remove",
                                  });
                                  if (confirmed) {
                                    tenantSubscriptionService
                                      .removePaymentMethod(pm.id)
                                      .then((data) => {
                                        setSubscriptionData(data);
                                        toast.success(
                                          `${pm.brand} ****${pm.last4 ?? "----"} removed`,
                                        );
                                      })
                                      .catch((error) => {
                                        toast.error(
                                          error instanceof Error
                                            ? error.message
                                            : "Unable to remove payment method",
                                        );
                                      });
                                  }
                                }}
                              >
                                <Trash2 className="w-4 h-4 mr-2" /> Remove Card
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add Card - the card is entered in Razorpay's checkout, not here */}
                {showAddCard && (
                  <div className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 mb-5">
                    <h4
                      className="text-sm text-gray-900 dark:text-white mb-2"
                      style={{ fontWeight: 600 }}
                    >
                      Add New Card
                    </h4>
                    <p className="text-xs text-gray-600 dark:text-zinc-400 flex items-start gap-1.5">
                      <Lock className="w-3.5 h-3.5 mt-px shrink-0" />
                      <span>
                        Your card is added securely through Razorpay. You will
                        enter the card details in Razorpay&apos;s checkout
                        window, not on this page, and a small verification
                        payment confirms the card.
                      </span>
                    </p>
                    <div className="flex items-center gap-2 mt-4">
                      <Button
                        size="sm"
                        className="bg-[var(--brand-primary)] hover:bg-[#1e7fa3] text-white"
                        disabled={cardCheckoutPending}
                        onClick={handleAddPaymentMethod}
                      >
                        <CreditCard className="w-4 h-4 mr-1" />
                        Continue to Razorpay
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setShowAddCard(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                {/* Billing Information */}
                <div className="p-4 rounded-lg border border-gray-200 dark:border-zinc-800">
                  <h4
                    className="text-sm text-gray-900 dark:text-white mb-4"
                    style={{ fontWeight: 600 }}
                  >
                    Billing Information
                  </h4>
                  <form
                    onSubmit={billingForm.handleSubmit(
                      handleBillingProfileSubmit,
                    )}
                    className="grid grid-cols-1 md:grid-cols-2 gap-4"
                  >
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Billing Email
                      </Label>
                      <Input {...billingForm.register("billingEmail")} />
                      {billingForm.formState.errors.billingEmail ? (
                        <p className="text-xs text-red-500 mt-1">
                          {billingForm.formState.errors.billingEmail.message}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Company Name
                      </Label>
                      <Input {...billingForm.register("companyName")} />
                      {billingForm.formState.errors.companyName ? (
                        <p className="text-xs text-red-500 mt-1">
                          {billingForm.formState.errors.companyName.message}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        GST / Tax ID
                      </Label>
                      <Input {...billingForm.register("taxId")} />
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Billing Address
                      </Label>
                      <Input {...billingForm.register("billingAddress")} />
                    </div>
                  </form>
                  <div className="flex items-center gap-2 mt-4">
                    <Button
                      type="button"
                      size="sm"
                      className="bg-[var(--brand-primary)] hover:bg-[#1e7fa3] text-white"
                      onClick={billingForm.handleSubmit(
                        handleBillingProfileSubmit,
                      )}
                    >
                      <Check className="w-4 h-4 mr-1" /> Save Changes
                    </Button>
                  </div>
                </div>
              </div>
            </TabsContent>

            {/* ═══════ BILLING HISTORY TAB ═══════ */}
            <TabsContent value="history" className="mt-0 p-0">
              {/* Summary strip */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-1">
                      <Receipt className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Total Invoices
                      </span>
                    </div>
                    <p
                      className="text-xl text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {invoiceHistory.length}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-1">
                      <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Total Paid
                      </span>
                    </div>
                    <p
                      className="text-xl text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {formatCurrencyAmount(
                        currentSubscription.totalPaid,
                        billingCurrency,
                      )}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2 mb-1">
                      <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                      <span className="text-xs text-gray-600 dark:text-zinc-400">
                        Next Billing
                      </span>
                    </div>
                    <p
                      className="text-xl text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {new Date(
                        currentSubscription.nextBillingDate,
                      ).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </p>
                  </div>
                </div>
              </div>

              {/* Invoices Table */}
              <div className="px-2 py-4">
                <DataTable
                  columns={invoiceColumns}
                  data={invoiceHistory}
                  mobileCard={(inv) => (
                    <div className="p-3 rounded-lg border border-gray-200 dark:border-zinc-800">
                      <div className="flex items-center justify-between mb-1.5">
                        <span
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {inv.number}
                        </span>
                        <Badge
                          variant="secondary"
                          className={
                            inv.status === "paid"
                              ? "bg-green-500/10 text-green-600 dark:text-green-400"
                              : inv.status === "pending"
                                ? "bg-yellow-500/10 text-yellow-600 dark:text-yellow-400"
                                : inv.status === "failed"
                                  ? "bg-red-500/10 text-red-600 dark:text-red-400"
                                  : "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                          }
                        >
                          {inv.status.charAt(0).toUpperCase() +
                            inv.status.slice(1)}
                        </Badge>
                      </div>
                      <p className="text-xs text-gray-600 dark:text-zinc-400 mb-1">
                        {inv.description}
                      </p>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-gray-400 dark:text-zinc-500">
                          {inv.date}
                        </span>
                        <span
                          className="text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {inv.amount}
                        </span>
                      </div>
                    </div>
                  )}
                />
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
