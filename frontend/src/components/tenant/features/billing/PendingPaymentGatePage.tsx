"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CreditCard,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { authService } from "@/services/auth.service";
import {
  onboardingService,
  type OnboardingRazorpayOrderResponse,
  type OnboardingPaymentStatusResponse,
} from "@/services/onboarding.service";
import { plansService, type PlanEntity } from "@/services/plans.service";
import { useTheme } from "@/contexts/ThemeContext";
import { Routes } from "@/config/routes";
import { toast } from "sonner";
import { useBrandColors } from "@/hooks/use-brand-colors";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/lib/tenant-permissions";

type RazorpaySuccessResponse = {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

type RazorpayInstance = {
  open: () => void;
  on: (event: "payment.failed", handler: () => void) => void;
};

type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill: {
    name: string;
    email: string;
    contact: string;
  };
  theme?: {
    color?: string;
  };
  modal?: {
    ondismiss?: () => void;
  };
  handler: (response: RazorpaySuccessResponse) => void;
};

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

async function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  if (window.Razorpay) return true;

  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

interface GatePlanOption {
  id: string;
  name: string;
  description: string;
  features: string[];
  durationOptions: Array<{ durationMonths: number; pricePerMonth: number }>;
}

function toGatePlanOption(plan: PlanEntity): GatePlanOption {
  const basePrice = Number(plan.basePrice || 0);
  const durationOptions =
    plan.durationOptions?.length > 0
      ? plan.durationOptions
          .map((option) => ({
            durationMonths: Number(option.durationMonths),
            pricePerMonth: Number(option.pricePerMonth),
          }))
          .sort((a, b) => a.durationMonths - b.durationMonths)
      : [{ durationMonths: 1, pricePerMonth: basePrice }];
  const features = plan.features
    .map((feature) => feature.title)
    .filter(Boolean)
    .slice(0, 6);

  return {
    id: plan.id,
    name: plan.name,
    description: plan.description ?? "",
    features: features.length > 0 ? features : plan.popularFeatures.slice(0, 6),
    durationOptions,
  };
}

/** Same arithmetic as the server's onboarding pricing: 18% tax on top. */
function priceFor(pricePerMonth: number, durationMonths: number) {
  const subtotal = Number((pricePerMonth * durationMonths).toFixed(2));
  const tax = Number((subtotal * 0.18).toFixed(2));
  return { subtotal, tax, total: Number((subtotal + tax).toFixed(2)) };
}

function getBadgeClass(status: string): string {
  switch (status) {
    case "paid":
      return "bg-green-500/10 text-green-600 dark:text-green-400";
    case "failed":
      return "bg-red-500/10 text-red-600 dark:text-red-400";
    case "cancelled":
      return "bg-gray-500/10 text-gray-600 dark:text-gray-400";
    case "verification_pending":
      return "bg-amber-500/10 text-amber-600 dark:text-amber-400";
    default:
      return "bg-blue-500/10 text-blue-600 dark:text-blue-400";
  }
}

const subscribeToNothing = () => () => {};

export function PendingPaymentGatePage() {
  const brand = useBrandColors();
  const { currencySymbol } = useTheme();
  const router = useRouter();
  const [plans, setPlans] = useState<GatePlanOption[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [selectedDuration, setSelectedDuration] = useState(1);
  const [status, setStatus] = useState<OnboardingPaymentStatusResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  // Paying and re-checking with the gateway both need onboarding:update.
  // Checked on the role alone, not the plan: the plan is what is unpaid.
  const { permissionSlugs, permissionsLoading } = useAuth();
  // The browser reads permissions from its cache on the first render and the
  // server cannot, so they count only after hydration or the two disagree.
  const hydrated = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
  const canPay =
    hydrated &&
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:onboarding:update");

  const summaryText = useMemo(() => {
    if (!status) return "";
    if (status.paymentStatus === "verification_pending") {
      return "Your payment is being verified. Refresh status if you just completed payment.";
    }
    if (status.paymentStatus === "failed") {
      return "Your previous payment attempt failed. Retry payment to activate the tenant workspace.";
    }
    if (status.paymentStatus === "cancelled") {
      return "Checkout was cancelled before activation. Restart payment to continue.";
    }
    if (status.paymentStatus === "paid" && status.canAccessTenant) {
      return "Payment is confirmed. Redirecting you to the dashboard.";
    }
    return "Your tenant is created but payment is still pending. Complete payment to unlock the workspace.";
  }, [status]);

  const refreshStatus = useCallback(async (reconcile = false) => {
    try {
      const next = reconcile
        ? await onboardingService.reconcileTenantPayment()
        : await onboardingService.getTenantPaymentStatus();
      setStatus(next);
      if (next.canAccessTenant) {
        // A full load, so the dashboard reads the now-active plan's
        // permissions and menus instead of the payment gate's.
        window.location.replace(Routes.DashboardOverview);
      }
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load payment status",
      );
    } finally {
      setLoading(false);
      setProcessing(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    const loadPlans = async () => {
      try {
        const rows = await plansService.getPublicPlans();
        setPlans(rows.map(toGatePlanOption));
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load plans",
        );
      } finally {
        setPlansLoading(false);
      }
    };

    void loadPlans();
  }, []);

  // Start from the plan picked at signup, once both plans and status are in.
  useEffect(() => {
    if (!plans.length || !status || selectedPlanId) return;
    const initial =
      plans.find((plan) => plan.id === status.selectedPlanId) ?? plans[0];
    const initialDuration =
      initial.durationOptions.find(
        (option) => option.durationMonths === status.selectedDurationMonths,
      )?.durationMonths ?? initial.durationOptions[0].durationMonths;
    setSelectedPlanId(initial.id);
    setSelectedDuration(initialDuration);
  }, [plans, status, selectedPlanId]);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? null,
    [plans, selectedPlanId],
  );
  const selectedOption =
    selectedPlan?.durationOptions.find(
      (option) => option.durationMonths === selectedDuration,
    ) ??
    selectedPlan?.durationOptions[0] ??
    null;
  const pricing = selectedOption
    ? priceFor(selectedOption.pricePerMonth, selectedOption.durationMonths)
    : null;
  const isFreeSelection = pricing !== null && pricing.total <= 0;

  const handleSelectPlan = (planId: string) => {
    setSelectedPlanId(planId);
    const plan = plans.find((item) => item.id === planId);
    if (plan?.durationOptions.length) {
      setSelectedDuration(plan.durationOptions[0].durationMonths);
    }
  };

  const openCheckout = async (order: OnboardingRazorpayOrderResponse) => {
    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      throw new Error("Unable to load Razorpay checkout.");
    }
    const Razorpay = window.Razorpay;

    return new Promise<void>((resolve, reject) => {
      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: order.tenantName,
        description: order.description,
        order_id: order.orderId,
        prefill: order.prefill,
        theme: { color: brand.primary },
        modal: {
          ondismiss: () => {
            setProcessing(false);
            void refreshStatus(true);
            resolve();
          },
        },
        handler: (razorpayResponse) => {
          const verify = async () => {
            try {
              await onboardingService.verifyTenantPayment({
                razorpayOrderId: razorpayResponse.razorpay_order_id,
                razorpayPaymentId: razorpayResponse.razorpay_payment_id,
                razorpaySignature: razorpayResponse.razorpay_signature,
                paymentMethod: "razorpay",
              });
              toast.success("Payment verified successfully.");
              await refreshStatus(true);
              resolve();
            } catch (error) {
              toast.error(
                error instanceof Error
                  ? error.message
                  : "Payment verification failed",
              );
              await refreshStatus(true);
              reject(error);
            }
          };

          void verify();
        },
      });

      checkout.on("payment.failed", () => {
        setProcessing(false);
        void refreshStatus(true);
        resolve();
      });

      checkout.open();
    });
  };

  const handleRepay = async () => {
    try {
      if (!selectedOption) return;
      setProcessing(true);
      const order = await onboardingService.createTenantPaymentOrder({
        planId: selectedPlanId,
        durationMonths: selectedOption.durationMonths,
      });
      if (!order.requiresPayment) {
        toast.success("Free plan activated.");
        await refreshStatus();
        return;
      }
      await openCheckout(order);
    } catch (error) {
      setProcessing(false);
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to create payment order",
      );
    }
  };

  const handleLogout = async () => {
    try {
      setLoggingOut(true);
      await authService.logout();
      router.replace(Routes.Login);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Logout failed");
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="min-h-screen bg-linear-to-b from-white to-gray-50 dark:from-black dark:to-zinc-950">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-col gap-2">
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-[var(--brand-primary)]">
            Payment Gate
          </p>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
            Pending Payment
          </h1>
          <p className="max-w-2xl text-sm text-gray-600 dark:text-zinc-400">
            Your workspace is locked until payment is verified. Complete or
            retry payment below to unlock tenant access.
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.4fr_0.9fr]">
          <Card className="border-gray-200 dark:border-zinc-800">
            <CardHeader className="border-b border-gray-200 dark:border-zinc-800">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <CardTitle className="text-gray-900 dark:text-white">
                    Tenant Access Paused Until Payment
                  </CardTitle>
                  <p className="mt-2 text-sm text-gray-600 dark:text-zinc-400">
                    {summaryText}
                  </p>
                </div>
                <Badge
                  className={
                    status
                      ? getBadgeClass(status.paymentStatus)
                      : "bg-blue-500/10 text-blue-600"
                  }
                >
                  {status?.paymentStatus ?? "loading"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                    Tenant Status
                  </p>
                  <p className="mt-2 text-lg font-semibold text-gray-900 dark:text-white">
                    {status?.tenantStatus ?? "pending_payment"}
                  </p>
                </div>
                <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
                  <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-zinc-500">
                    Current Order
                  </p>
                  <p className="mt-2 break-all text-sm font-semibold text-gray-900 dark:text-white">
                    {status?.orderId ?? "No active order"}
                  </p>
                </div>
              </div>

              {status?.failureReason ? (
                <div className="flex gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-300">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{status.failureReason}</span>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-3">
                {canPay ? (
                <Button
                  variant="outline"
                  onClick={() => {
                    setProcessing(true);
                    void refreshStatus(true);
                  }}
                  disabled={loading || processing}
                >
                  {processing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-2 h-4 w-4" />
                  )}
                  Refresh Status
                </Button>
                ) : null}
                <Button
                  variant="outline"
                  onClick={handleLogout}
                  disabled={loggingOut}
                >
                  {loggingOut ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <LogOut className="mr-2 h-4 w-4" />
                  )}
                  Logout
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className="border-gray-200 dark:border-zinc-800">
            <CardHeader>
              <CardTitle className="text-gray-900 dark:text-white">
                What You Can Do Now
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm text-gray-600 dark:text-zinc-400">
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <div className="flex items-center gap-2 text-gray-900 dark:text-white">
                  <ShieldCheck className="h-4 w-4 text-[var(--brand-primary)]" />
                  <span className="font-medium">Secure repayment</span>
                </div>
                <p className="mt-2">
                  Use Razorpay to complete payment. Activation happens only
                  after server verification.
                </p>
              </div>
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
                <p className="font-medium text-gray-900 dark:text-white">
                  Need help?
                </p>
                <p className="mt-2">
                  If money was deducted but access is still blocked, use Refresh
                  Status first. If the status does not change, contact support.
                </p>
                <p className="mt-2 text-xs text-gray-500 dark:text-zinc-500">
                  support@klinivate.com
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        {canPay ? (
          <Card className="mt-4 border-gray-200 dark:border-zinc-800">
            <CardHeader className="border-b border-gray-200 dark:border-zinc-800">
              <CardTitle className="text-gray-900 dark:text-white">
                Choose Your Plan
              </CardTitle>
              <p className="mt-2 text-sm text-gray-600 dark:text-zinc-400">
                Pick any plan and pay to unlock the workspace. A free plan is
                activated straight away, without payment.
              </p>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
              {plansLoading ? (
                <p className="py-8 text-center text-sm text-gray-600 dark:text-zinc-400">
                  Loading plans...
                </p>
              ) : plans.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-600 dark:text-zinc-400">
                  No plans are available right now. Contact support.
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    {plans.map((plan) => {
                      const from = Math.min(
                        ...plan.durationOptions.map(
                          (option) => option.pricePerMonth,
                        ),
                      );
                      const selected = plan.id === selectedPlanId;
                      return (
                        <Card
                          key={plan.id}
                          role="button"
                          tabIndex={0}
                          aria-pressed={selected}
                          onClick={() => handleSelectPlan(plan.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              handleSelectPlan(plan.id);
                            }
                          }}
                          className={`cursor-pointer transition-all ${
                            selected
                              ? "border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]"
                              : "border-gray-200 hover:border-[var(--brand-primary)] dark:border-zinc-800"
                          }`}
                        >
                          <CardHeader>
                            <CardTitle className="text-gray-900 dark:text-white">
                              {plan.name}
                            </CardTitle>
                            <CardDescription className="text-gray-600 dark:text-zinc-400">
                              {plan.description ||
                                "Suitable for healthcare teams"}
                            </CardDescription>
                            <div className="mt-3">
                              {plan.durationOptions.length > 1 && from > 0 ? (
                                <span className="text-gray-600 dark:text-zinc-400">
                                  from{" "}
                                </span>
                              ) : null}
                              <span className="text-3xl font-bold text-gray-900 dark:text-white">
                                {from <= 0 ? "Free" : `${currencySymbol}${from}`}
                              </span>
                              {from > 0 ? (
                                <span className="text-gray-600 dark:text-zinc-400">
                                  /month
                                </span>
                              ) : null}
                            </div>
                          </CardHeader>
                          {plan.features.length > 0 ? (
                            <CardContent>
                              <ul className="space-y-2">
                                {plan.features.map((feature) => (
                                  <li
                                    key={feature}
                                    className="flex items-start gap-2"
                                  >
                                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                                    <span className="text-sm text-gray-600 dark:text-zinc-400">
                                      {feature}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </CardContent>
                          ) : null}
                        </Card>
                      );
                    })}
                  </div>

                  {selectedPlan && selectedOption && pricing ? (
                    <div className="grid gap-4 md:grid-cols-2 md:items-end">
                      <div>
                        <p className="mb-2 text-sm text-gray-600 dark:text-zinc-400">
                          Billing duration
                        </p>
                        <Select
                          value={String(selectedOption.durationMonths)}
                          onValueChange={(value) =>
                            setSelectedDuration(Number(value))
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Select duration" />
                          </SelectTrigger>
                          <SelectContent>
                            {selectedPlan.durationOptions.map((option) => (
                              <SelectItem
                                key={option.durationMonths}
                                value={String(option.durationMonths)}
                              >
                                {option.durationMonths}{" "}
                                {option.durationMonths === 1
                                  ? "Month"
                                  : "Months"}{" "}
                                - {currencySymbol}
                                {option.pricePerMonth}/mo
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1 rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm dark:border-zinc-800 dark:bg-zinc-900">
                        <div className="flex justify-between text-gray-600 dark:text-zinc-400">
                          <span>Subtotal</span>
                          <span>
                            {currencySymbol}
                            {pricing.subtotal.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between text-gray-600 dark:text-zinc-400">
                          <span>Tax (18%)</span>
                          <span>
                            {currencySymbol}
                            {pricing.tax.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between font-semibold text-gray-900 dark:text-white">
                          <span>Total</span>
                          <span>
                            {currencySymbol}
                            {pricing.total.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex justify-end">
                    <Button
                      onClick={handleRepay}
                      disabled={
                        loading ||
                        processing ||
                        !selectedOption ||
                        !status?.canRetryPayment
                      }
                      className="bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
                    >
                      {processing ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <CreditCard className="mr-2 h-4 w-4" />
                      )}
                      {isFreeSelection
                        ? "Activate Free Plan"
                        : `Pay ${currencySymbol}${pricing?.total.toFixed(2) ?? ""}`}
                    </Button>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
