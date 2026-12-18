"use client";

import { Routes } from "@/config/routes";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  CheckCircle2,
  ArrowRight,
  Download,
  Loader2,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { BrandMark } from "@/components/shared/BrandMark";
import { useTheme } from "@/contexts/ThemeContext";
import {
  mapResumeRegistration,
  mapResumeSelectedPlan,
  resolveOnboardingResumeRoute,
  useOnboardingResume,
} from "@/lib/onboarding-resume";
import {
  buildOnboardingPath,
  onboardingStorage,
} from "@/lib/onboarding-storage";
import {
  onboardingService,
  type OnboardingPaymentStatusResponse,
} from "@/services/onboarding.service";
import { toast } from "sonner";
import { useBrandColors } from "@/hooks/use-brand-colors";
import { buildOnboardedLoginHash } from "@/lib/onboarding-login-handoff";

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

const loadRazorpayScript = async (): Promise<boolean> => {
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
};

const buildTenantLoginUrl = (slug: string, email?: string | null): string => {
  const normalizedSlug = slug.trim().toLowerCase();
  const handoff = buildOnboardedLoginHash(email);
  if (!normalizedSlug || typeof window === "undefined") {
    return `${Routes.Login}${handoff}`;
  }

  const { protocol, hostname, port } = window.location;
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost";
  const hostParts = hostname.split(".");

  let tenantHost = `${normalizedSlug}.${rootDomain}`;

  if (
    hostname !== "localhost" &&
    hostname !== "127.0.0.1" &&
    hostParts.length >= 3
  ) {
    // Replace current subdomain (e.g., admin.<root-domain> -> slug.<root-domain>).
    tenantHost = `${normalizedSlug}.${hostParts.slice(1).join(".")}`;
  }

  const portSegment = port ? `:${port}` : "";
  return `${protocol}//${tenantHost}${portSegment}${Routes.Login}${handoff}`;
};

const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export default function Success() {
  const brand = useBrandColors();
  const router = useRouter();
  const { logoUrl, appName, currencySymbol } = useTheme();
  const {
    effectiveToken,
    hasOnboardingToken,
    loading: loadingResume,
    resumeData,
  } = useOnboardingResume();
  const [orderNumber] = useState(() => `ORD-${Date.now()}`);
  const [status, setStatus] = useState<OnboardingPaymentStatusResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [retryingPayment, setRetryingPayment] = useState(false);
  const userData = resumeData
    ? mapResumeRegistration(resumeData.registration)
    : null;
  const selectedPlan = mapResumeSelectedPlan(resumeData?.selectedPlan);
  const tenantSlug = resumeData?.tenantSlug ?? null;

  useEffect(() => {
    if (loadingResume) {
      return;
    }

    if (!hasOnboardingToken || !effectiveToken) {
      router.push(Routes.Register);
      return;
    }

    if (resumeData) {
      const targetPath = resolveOnboardingResumeRoute(resumeData.currentStep);
      const paymentState = status ?? resumeData.payment;
      const canStayOnSuccess =
        targetPath === Routes.OnboardingSuccess ||
        [
          "order_created",
          "verification_pending",
          "failed",
          "cancelled",
          "not_started",
        ].includes(paymentState.paymentStatus);

      if (!canStayOnSuccess) {
        router.replace(
          buildOnboardingPath(targetPath, {
            onboardingToken: effectiveToken,
          }),
        );
      }
    }
  }, [
    effectiveToken,
    hasOnboardingToken,
    loadingResume,
    resumeData,
    router,
    status,
  ]);

  useEffect(() => {
    if (!effectiveToken) {
      setLoading(false);
      return;
    }

    const loadStatus = async () => {
      try {
        const next = await onboardingService.getPaymentStatus({
          onboardingToken: effectiveToken,
        });
        setStatus(next);
      } catch {
        setStatus(null);
      } finally {
        setLoading(false);
      }
    };

    void loadStatus();
  }, [effectiveToken]);

  const resolvedStatus = status ?? resumeData?.payment ?? null;
  const isPaymentSuccess = resolvedStatus?.canAccessTenant ?? false;
  const isPendingState =
    resolvedStatus?.paymentStatus === "order_created" ||
    resolvedStatus?.paymentStatus === "verification_pending" ||
    resolvedStatus?.paymentStatus === "not_started";
  const canRetryPayment =
    Boolean(resolvedStatus?.canRetryPayment) && Boolean(selectedPlan);

  const handleGoToDashboard = () => {
    const slug = userData?.slug ?? tenantSlug;
    if (!slug) {
      router.push(Routes.Register);
      return;
    }

    // Signup does not sign the owner in (no session cookie is issued here, and
    // one could not be shared across subdomains anyway), so this is a handoff
    // to their own sign-in page with their email filled in.
    const redirectUrl = buildTenantLoginUrl(slug, userData?.email);
    onboardingStorage.clear();

    if (redirectUrl.startsWith("http")) {
      window.location.assign(redirectUrl);
      return;
    }

    router.push(redirectUrl);
  };

  const handleRefreshStatus = async () => {
    if (!effectiveToken) {
      return;
    }

    try {
      setLoading(true);
      const next = await onboardingService.getPaymentStatus({
        onboardingToken: effectiveToken,
      });
      setStatus(next);
    } finally {
      setLoading(false);
    }
  };

  const handleRetryPayment = async () => {
    if (!effectiveToken || !selectedPlan) {
      return;
    }

    try {
      setRetryingPayment(true);
      const order = await onboardingService.createPaymentOrder({
        onboardingToken: effectiveToken,
        planId: selectedPlan.id,
        durationMonths: selectedPlan.durationMonths,
      });
      if (!order.requiresPayment) {
        toast.success("Free plan activated.");
        setRetryingPayment(false);
        await handleRefreshStatus();
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error("Unable to load Razorpay checkout.");
      }

      const markFailed = async (
        statusValue: "cancelled" | "failed",
        reason: string,
      ) => {
        try {
          const next = await onboardingService.recordCheckoutState({
            onboardingToken: effectiveToken,
            status: statusValue,
            reason,
          });
          setStatus(next);
        } catch {
          await handleRefreshStatus();
        } finally {
          setRetryingPayment(false);
        }
      };

      const checkout = new window.Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: appName,
        description: order.description,
        order_id: order.orderId,
        prefill: order.prefill,
        theme: { color: brand.primary },
        modal: {
          ondismiss: () => {
            void markFailed("cancelled", "checkout_dismissed");
          },
        },
        handler: (razorpayResponse) => {
          const verify = async () => {
            try {
              await onboardingService.verifyPayment({
                onboardingToken: effectiveToken,
                razorpayOrderId: razorpayResponse.razorpay_order_id,
                razorpayPaymentId: razorpayResponse.razorpay_payment_id,
                razorpaySignature: razorpayResponse.razorpay_signature,
                paymentMethod: "razorpay",
              });
              await handleRefreshStatus();
            } catch (error) {
              toast.error(
                error instanceof Error
                  ? error.message
                  : "Payment verification failed",
              );
              await markFailed("failed", "verification_failed");
            } finally {
              setRetryingPayment(false);
            }
          };

          void verify();
        },
      });

      checkout.on("payment.failed", () => {
        void markFailed("failed", "payment_failed");
      });

      checkout.open();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to retry payment",
      );
      setRetryingPayment(false);
    }
  };

  // The amounts the server priced and charged (the plan snapshot taken at
  // plan selection), not a recomputation here that can drift from them.
  const serverPlan = resumeData?.selectedPlan ?? null;
  const subtotal =
    serverPlan?.subtotalAmount ??
    (selectedPlan ? selectedPlan.pricePerMonth * selectedPlan.durationMonths : 0);
  const tax = serverPlan?.taxAmount ?? subtotal * 0.18;
  const total = serverPlan?.totalAmount ?? subtotal + tax;
  // The gateway's order id once there is one; the placeholder only before.
  const displayOrderNumber = resolvedStatus?.orderId ?? orderNumber;

  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  const nextBilling = useMemo(() => {
    if (!selectedPlan) return "";
    const nextBillingDate = new Date();
    nextBillingDate.setMonth(
      nextBillingDate.getMonth() + selectedPlan.durationMonths,
    );
    return nextBillingDate.toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  }, [selectedPlan]);

  const handlePrintReceipt = () => {
    if (typeof window === "undefined" || !selectedPlan) return;

    // No "noopener" here: with it, window.open always returns null, so the
    // receipt was never written and the whole page (buttons included) was
    // printed instead (QA 12-Oct row 35). The opener link is cut by hand.
    const printWindow = window.open("", "_blank", "width=900,height=1200");
    if (!printWindow) {
      window.print();
      return;
    }
    printWindow.opener = null;

    const facilityName =
      userData?.facilityName ?? tenantSlug ?? "Your Facility";
    const administrator = userData
      ? `${userData.firstName} ${userData.lastName}`
      : "Tenant Administrator";
    const email = userData?.email ?? "Registered Email";
    const durationLabel = `${selectedPlan.durationMonths} ${
      selectedPlan.durationMonths === 1 ? "Month" : "Months"
    }`;
    const invoiceNumber = `INV-${new Date().getFullYear()}-${displayOrderNumber.replace(/^(ORD-|order_)/, "")}`;
    const amountPaid = `${currencySymbol}${total.toFixed(2)}`;
    const safeAppName = escapeHtml(appName);
    const safeLogoUrl = escapeHtml(logoUrl);
    const safeInvoiceNumber = escapeHtml(invoiceNumber);
    const safeOrderNumber = escapeHtml(displayOrderNumber);
    const safeFacilityName = escapeHtml(facilityName);
    const safeAdministrator = escapeHtml(administrator);
    const safeEmail = escapeHtml(email);
    const safeToday = escapeHtml(today);
    const safePlanName = escapeHtml(selectedPlan.name);
    const safeDurationLabel = escapeHtml(durationLabel);
    const safeNextBilling = escapeHtml(nextBilling);
    const safeCurrencySymbol = escapeHtml(currencySymbol);
    const safeAmountPaid = escapeHtml(amountPaid);

    printWindow.document.write(`
      <!doctype html>
      <html>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Invoice ${safeInvoiceNumber}</title>
        <style>
          * { box-sizing: border-box; }
          body {
            margin: 0;
            padding: 28px;
            font-family: Arial, Helvetica, sans-serif;
            color: #0f172a;
            background: #f8fafc;
          }
          .invoice {
            max-width: 820px;
            margin: 0 auto;
            background: #ffffff;
            border: 1px solid #e2e8f0;
            border-radius: 16px;
            overflow: hidden;
          }
          .header {
            padding: 24px 28px;
            border-bottom: 1px solid #e2e8f0;
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            gap: 16px;
          }
          .brand {
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .brand img {
            width: 28px;
            height: 28px;
            object-fit: contain;
          }
          .brand-name {
            font-size: 20px;
            font-weight: 700;
          }
          .tag {
            display: inline-block;
            padding: 6px 10px;
            border-radius: 999px;
            font-size: 12px;
            font-weight: 700;
            color: #166534;
            background: #dcfce7;
          }
          .content {
            padding: 28px;
          }
          .invoice-title {
            margin: 0 0 6px;
            font-size: 28px;
            font-weight: 800;
          }
          .sub {
            margin: 0;
            color: #475569;
            font-size: 14px;
          }
          .grid {
            margin-top: 24px;
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 18px;
          }
          .panel {
            border: 1px solid #e2e8f0;
            border-radius: 12px;
            padding: 14px 16px;
            background: #ffffff;
          }
          .panel h3 {
            margin: 0 0 10px;
            font-size: 13px;
            color: #475569;
            text-transform: uppercase;
            letter-spacing: 0.4px;
          }
          .row {
            display: flex;
            justify-content: space-between;
            gap: 16px;
            margin-bottom: 8px;
            font-size: 14px;
          }
          .row:last-child {
            margin-bottom: 0;
          }
          .label {
            color: #64748b;
          }
          .value {
            font-weight: 600;
            text-align: right;
            color: #0f172a;
          }
          .line-items {
            margin-top: 24px;
            border: 1px solid #e2e8f0;
            border-radius: 12px;
            overflow: hidden;
          }
          table {
            width: 100%;
            border-collapse: collapse;
          }
          th, td {
            padding: 12px 14px;
            border-bottom: 1px solid #e2e8f0;
            font-size: 14px;
          }
          th {
            text-align: left;
            background: #f8fafc;
            color: #334155;
            font-weight: 700;
          }
          td:last-child, th:last-child {
            text-align: right;
          }
          tr:last-child td {
            border-bottom: 0;
          }
          .totals {
            margin-top: 16px;
            margin-left: auto;
            width: min(100%, 340px);
            border: 1px solid #e2e8f0;
            border-radius: 12px;
            overflow: hidden;
          }
          .totals .row {
            margin: 0;
            padding: 10px 14px;
            border-bottom: 1px solid #e2e8f0;
          }
          .totals .row:last-child {
            border-bottom: 0;
          }
          .grand {
            background: #f0f9ff;
            font-size: 18px;
            font-weight: 800;
          }
          .foot {
            margin-top: 22px;
            font-size: 12px;
            color: #64748b;
            text-align: center;
          }
          @page {
            /* No page margin leaves the browser no room for its own header
               and footer (title, URL, date); the body supplies the margin. */
            margin: 0;
          }
          @media print {
            body {
              background: #ffffff;
              padding: 12mm;
            }
            .invoice {
              border: 0;
              border-radius: 0;
              max-width: none;
            }
          }
        </style>
      </head>
      <body>
        <main class="invoice">
          <header class="header">
            <div class="brand">
              <img src="${safeLogoUrl}" alt="${safeAppName}" />
              <div class="brand-name">${safeAppName}</div>
            </div>
            <span class="tag">PAID</span>
          </header>
          <section class="content">
            <h1 class="invoice-title">Invoice Receipt</h1>
            <p class="sub">Invoice #${safeInvoiceNumber} | Order #${safeOrderNumber}</p>

            <div class="grid">
              <div class="panel">
                <h3>Billed To</h3>
                <div class="row"><span class="label">Facility</span><span class="value">${safeFacilityName}</span></div>
                <div class="row"><span class="label">Administrator</span><span class="value">${safeAdministrator}</span></div>
                <div class="row"><span class="label">Email</span><span class="value">${safeEmail}</span></div>
              </div>
              <div class="panel">
                <h3>Invoice Details</h3>
                <div class="row"><span class="label">Issue Date</span><span class="value">${safeToday}</span></div>
                <div class="row"><span class="label">Plan</span><span class="value">${safePlanName}</span></div>
                <div class="row"><span class="label">Duration</span><span class="value">${safeDurationLabel}</span></div>
                <div class="row"><span class="label">Next Billing</span><span class="value">${safeNextBilling}</span></div>
              </div>
            </div>

            <div class="line-items">
              <table>
                <thead>
                  <tr>
                    <th>Description</th>
                    <th>Qty</th>
                    <th>Unit Price</th>
                    <th>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>${safePlanName} Plan Subscription</td>
                    <td>${selectedPlan.durationMonths}</td>
                    <td>${safeCurrencySymbol}${selectedPlan.pricePerMonth.toFixed(2)}</td>
                    <td>${safeCurrencySymbol}${subtotal.toFixed(2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="totals">
              <div class="row"><span class="label">Subtotal</span><span class="value">${safeCurrencySymbol}${subtotal.toFixed(2)}</span></div>
              <div class="row"><span class="label">Tax (18%)</span><span class="value">${safeCurrencySymbol}${tax.toFixed(2)}</span></div>
              <div class="row grand"><span>Total Paid</span><span>${safeAmountPaid}</span></div>
            </div>

            <p class="foot">This is a computer-generated receipt and does not require a signature.</p>
          </section>
        </main>
      </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
    printWindow.onafterprint = () => printWindow.close();
  };

  if (!selectedPlan) {
    return null;
  }

  return (
    <div className="min-h-screen bg-linear-to-b from-white to-gray-50 dark:from-black dark:to-zinc-950">
      <div className="border-b border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center gap-3">
            <BrandMark className="w-8 h-8" />
            <span className="text-xl font-bold text-gray-900 dark:text-white">
              {appName}
            </span>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="text-center mb-8">
          <div
            className={`inline-flex items-center justify-center w-24 h-24 rounded-full mb-6 ${
              isPaymentSuccess
                ? "bg-green-100 dark:bg-green-950/30"
                : "bg-red-100 dark:bg-red-950/30"
            }`}
          >
            {isPaymentSuccess ? (
              <CheckCircle2 className="w-12 h-12 text-green-600 dark:text-green-400" />
            ) : (
              <XCircle className="w-12 h-12 text-red-600 dark:text-red-400" />
            )}
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold mb-4 text-gray-900 dark:text-white">
            {loading
              ? "Checking Payment Status"
              : isPaymentSuccess
                ? "Setup Successful!"
                : isPendingState
                  ? "Payment Pending"
                  : "Payment Failed"}
          </h1>
          <p className="text-lg text-gray-600 dark:text-zinc-400 max-w-2xl mx-auto">
            {loading
              ? "Please wait while we confirm your latest payment state."
              : isPaymentSuccess
                ? `Welcome to ${appName}! Your account is ready and your tenant workspace is active.`
                : isPendingState
                  ? "Your tenant is created, but payment is still pending verification. You can refresh the status or continue from tenant login."
                  : "We could not confirm your payment. Please retry from the tenant payment gate or refresh the current status."}
          </p>
        </div>

        <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 mb-6">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-gray-900 dark:text-white">
                  Order Confirmation
                </CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  Order #{displayOrderNumber}
                </CardDescription>
              </div>
              <Badge
                className={
                  isPaymentSuccess
                    ? "bg-green-100 text-green-800 dark:bg-green-950/30 dark:text-green-400 border-0"
                    : "bg-red-100 text-red-800 dark:bg-red-950/30 dark:text-red-400 border-0"
                }
              >
                {loading
                  ? "Checking"
                  : isPaymentSuccess
                    ? "Active"
                    : isPendingState
                      ? "Pending"
                      : "Failed"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1">
                    Facility Name
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {userData?.facilityName ?? tenantSlug ?? "Your Facility"}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1">
                    Administrator
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {userData
                      ? `${userData.firstName} ${userData.lastName}`
                      : "Tenant Administrator"}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1">
                    Email
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {userData?.email ?? "Registered Email"}
                  </p>
                </div>
              </div>
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1">
                    Plan
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {selectedPlan.name}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1">
                    Duration
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {selectedPlan.durationMonths}{" "}
                    {selectedPlan.durationMonths === 1 ? "Month" : "Months"}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1">
                    Activation Date
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {isPaymentSuccess ? today : "Pending verification"}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1">
                    Next Billing
                  </p>
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {isPaymentSuccess ? nextBilling : "--"}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-6 border-t border-gray-200 dark:border-zinc-800">
              <div className="flex items-center justify-between mb-2">
                <span className="text-gray-600 dark:text-zinc-400">
                  {selectedPlan.name} Plan
                </span>
                <span className="font-semibold text-gray-900 dark:text-white">
                  {currencySymbol}
                  {selectedPlan.pricePerMonth.toFixed(2)}/mo
                </span>
              </div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-gray-600 dark:text-zinc-400">
                  Duration
                </span>
                <span className="font-semibold text-gray-900 dark:text-white">
                  {selectedPlan.durationMonths}{" "}
                  {selectedPlan.durationMonths === 1 ? "Month" : "Months"}
                </span>
              </div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-gray-600 dark:text-zinc-400">
                  Subtotal
                </span>
                <span className="font-semibold text-gray-900 dark:text-white">
                  {currencySymbol}
                  {subtotal.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-gray-600 dark:text-zinc-400">
                  Tax (18%)
                </span>
                <span className="font-semibold text-gray-900 dark:text-white">
                  {currencySymbol}
                  {tax.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-gray-200 dark:border-zinc-800">
                <span className="text-lg font-bold text-gray-900 dark:text-white">
                  Total
                </span>
                <span className="text-2xl font-bold text-primary">
                  {currencySymbol}
                  {total.toFixed(2)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 print:hidden">
          <Button
            onClick={
              isPaymentSuccess ? handleGoToDashboard : handleRefreshStatus
            }
            className="bg-primary hover:bg-primary-hover text-white px-8 py-6 text-lg font-semibold"
            disabled={loading}
          >
            {loading ? (
              <>
                <Loader2 className="mr-2 w-5 h-5 animate-spin" />
                Checking
              </>
            ) : isPaymentSuccess ? (
              <>
                Go to Dashboard
                <ArrowRight className="ml-2 w-5 h-5" />
              </>
            ) : (
              <>
                Refresh Status
                <RefreshCw className="ml-2 w-5 h-5" />
              </>
            )}
          </Button>
          {!isPaymentSuccess && canRetryPayment && (
            <Button
              onClick={handleRetryPayment}
              variant="outline"
              className="border-gray-300 dark:border-zinc-700 px-8 py-6 text-lg font-semibold"
              disabled={retryingPayment || loading}
            >
              {retryingPayment ? (
                <>
                  <Loader2 className="mr-2 w-5 h-5 animate-spin" />
                  Opening Payment
                </>
              ) : (
                <>
                  Retry Payment
                  <RefreshCw className="ml-2 w-5 h-5" />
                </>
              )}
            </Button>
          )}
          {isPaymentSuccess && (
            <Button
              variant="outline"
              className="border-gray-300 dark:border-zinc-700 px-8 py-6 text-lg font-semibold"
              onClick={handlePrintReceipt}
            >
              <Download className="mr-2 w-5 h-5" />
              Download Receipt
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
