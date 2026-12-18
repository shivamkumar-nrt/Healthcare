"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowRight,
  ArrowLeft,
  Check,
  Building2,
  User,
  Mail,
  Phone,
  Calendar,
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
  type OnboardingPlanData,
} from "@/lib/onboarding-storage";
import {
  onboardingService,
  type OnboardingResumePlan,
} from "@/services/onboarding.service";
import {
  plansService,
  type PlanDurationOption,
} from "@/services/plans.service";
import { toast } from "sonner";
import { useBrandColors } from "@/hooks/use-brand-colors";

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

const hasMatchingResumePlan = (
  selectedPlan: OnboardingPlanData | null,
  resumedPlan: OnboardingResumePlan | null | undefined,
): boolean =>
  Boolean(
    selectedPlan &&
    resumedPlan &&
    resumedPlan.planId === selectedPlan.id &&
    resumedPlan.durationMonths === selectedPlan.durationMonths,
  );

export default function Overview() {
  const brand = useBrandColors();
  const router = useRouter();
  const { appName, currencySymbol } = useTheme();
  const {
    effectiveToken,
    hasOnboardingToken,
    loading: loadingResume,
    resumeData,
  } = useOnboardingResume();
  const [selectedPlan, setSelectedPlan] = useState<OnboardingPlanData | null>(
    null,
  );
  const [durationOptions, setDurationOptions] = useState<PlanDurationOption[]>(
    [],
  );
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (loadingResume) {
      return;
    }

    if (!hasOnboardingToken || !effectiveToken) {
      router.push("/onboarding/register");
      return;
    }

    if (resumeData) {
      const targetPath = resolveOnboardingResumeRoute(resumeData.currentStep);
      if (targetPath !== "/onboarding/overview") {
        router.replace(
          buildOnboardingPath(targetPath, {
            onboardingToken: effectiveToken,
          }),
        );
      }
    }
  }, [effectiveToken, hasOnboardingToken, loadingResume, resumeData, router]);

  useEffect(() => {
    setSelectedPlan(mapResumeSelectedPlan(resumeData?.selectedPlan));
  }, [resumeData?.selectedPlan]);

  useEffect(() => {
    if (!selectedPlan) return;

    const defaultOptions = [
      {
        durationMonths: selectedPlan.durationMonths,
        pricePerMonth: selectedPlan.pricePerMonth,
      },
    ];

    const loadDurationOptions = async () => {
      try {
        const plans = await plansService.getPublicPlans();
        const matchingPlan = plans.find((plan) => plan.id === selectedPlan.id);
        const options = matchingPlan?.durationOptions?.length
          ? [...matchingPlan.durationOptions].sort(
              (a, b) => a.durationMonths - b.durationMonths,
            )
          : defaultOptions;

        if (
          !options.some(
            (option) => option.durationMonths === selectedPlan.durationMonths,
          )
        ) {
          options.push({
            durationMonths: selectedPlan.durationMonths,
            pricePerMonth: selectedPlan.pricePerMonth,
          });
          options.sort((a, b) => a.durationMonths - b.durationMonths);
        }

        setDurationOptions(options);
      } catch {
        setDurationOptions(defaultOptions);
      }
    };

    void loadDurationOptions();
  }, [selectedPlan]);

  const subtotal = useMemo(() => {
    if (!selectedPlan) return 0;
    return selectedPlan.pricePerMonth * selectedPlan.durationMonths;
  }, [selectedPlan]);

  const tax = subtotal * 0.18;
  const total = subtotal + tax;

  const handleContinue = async () => {
    if (!selectedPlan) return;
    if (!effectiveToken) {
      toast.error(
        "Onboarding session missing. Please verify your email again.",
      );
      router.push("/onboarding/register");
      return;
    }

    try {
      setSubmitting(true);
      // Only resave the selection when the local review state diverges from the
      // server-resumed onboarding step.
      const shouldSyncPlanSelection = !hasMatchingResumePlan(
        selectedPlan,
        resumeData?.selectedPlan,
      );
      if (shouldSyncPlanSelection) {
        await onboardingService.selectPlan({
          onboardingToken: effectiveToken,
          planId: selectedPlan.id,
          durationMonths: selectedPlan.durationMonths,
        });
      }

      const order = await onboardingService.createPaymentOrder({
        onboardingToken: effectiveToken,
        planId: selectedPlan.id,
        durationMonths: selectedPlan.durationMonths,
      });
      if (!order.requiresPayment) {
        toast.success("Free plan activated.");
        setSubmitting(false);
        router.push(
          buildOnboardingPath("/onboarding/success", {
            onboardingToken: effectiveToken,
          }),
        );
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error("Unable to load Razorpay checkout.");
      }

      const redirectToFailed = (
        status: "cancelled" | "failed",
        reason?: string,
      ) => {
        const persistState = async () => {
          try {
            await onboardingService.recordCheckoutState({
              onboardingToken: effectiveToken,
              status,
              reason,
            });
          } catch {
            // Ignore best-effort checkout state persistence failures.
          } finally {
            setSubmitting(false);
            router.push(
              buildOnboardingPath("/onboarding/success", {
                onboardingToken: effectiveToken,
              }),
            );
          }
        };

        void persistState();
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
          ondismiss: () => redirectToFailed("cancelled", "checkout_dismissed"),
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
              router.push(
                buildOnboardingPath("/onboarding/success", {
                  onboardingToken: effectiveToken,
                }),
              );
            } catch (error) {
              toast.error(
                error instanceof Error
                  ? error.message
                  : "Payment verification failed",
              );
              redirectToFailed("failed", "verification_failed");
            } finally {
              setSubmitting(false);
            }
          };

          void verify();
        },
      });

      checkout.on("payment.failed", () =>
        redirectToFailed("failed", "payment_failed"),
      );
      checkout.open();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save selected plan",
      );
      setSubmitting(false);
    }
  };

  const handleBack = () => {
    if (!selectedPlan) {
      router.push(
        buildOnboardingPath("/onboarding/select-plan", {
          onboardingToken: effectiveToken,
        }),
      );
      return;
    }
    router.push(
      buildOnboardingPath("/onboarding/select-plan", {
        onboardingToken: effectiveToken,
        planId: selectedPlan.id,
        duration: selectedPlan.durationMonths,
      }),
    );
  };

  const handleDurationChange = (value: string) => {
    if (!selectedPlan) return;
    const duration = Number(value);
    const selectedOption = durationOptions.find(
      (option) => option.durationMonths === duration,
    );
    if (!selectedOption) return;

    const updatedPlan: OnboardingPlanData = {
      ...selectedPlan,
      durationMonths: selectedOption.durationMonths,
      pricePerMonth: selectedOption.pricePerMonth,
    };

    setSelectedPlan(updatedPlan);
  };

  const userData = resumeData
    ? mapResumeRegistration(resumeData.registration)
    : null;

  if (!userData || !selectedPlan) {
    return null;
  }

  return (
    <div className="min-h-screen bg-linear-to-b from-white to-gray-50 dark:from-black dark:to-zinc-950">
      <div className="border-b border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandMark className="w-8 h-8" />
              <span className="text-xl font-bold text-gray-900 dark:text-white">
                {appName}
              </span>
            </div>
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Step 4 of 5
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex items-center justify-between mb-12">
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center">
              <Check className="w-5 h-5" />
            </div>
            <div className="flex-1 h-1 bg-primary"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center">
              <Check className="w-5 h-5" />
            </div>
            <div className="flex-1 h-1 bg-primary"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center">
              <Check className="w-5 h-5" />
            </div>
            <div className="flex-1 h-1 bg-primary"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center font-semibold">
              4
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
            5
          </div>
        </div>

        <div className="text-center mb-12">
          <h1 className="text-3xl sm:text-4xl font-bold mb-4 text-gray-900 dark:text-white">
            Review Your Order
          </h1>
          <p className="text-lg text-gray-600 dark:text-zinc-400 max-w-2xl mx-auto">
            Please review your information before proceeding
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-gray-900 dark:text-white">
                    Account Information
                  </CardTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => router.push("/onboarding/register")}
                    className="text-primary hover:text-primary/90"
                  >
                    Edit
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <Building2 className="w-5 h-5 text-gray-600 dark:text-zinc-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-zinc-400">
                        Facility Name
                      </p>
                      <p className="font-medium text-gray-900 dark:text-white">
                        {userData.facilityName}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <User className="w-5 h-5 text-gray-600 dark:text-zinc-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-zinc-400">
                        Administrator
                      </p>
                      <p className="font-medium text-gray-900 dark:text-white">
                        {userData.firstName} {userData.lastName}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Mail className="w-5 h-5 text-gray-600 dark:text-zinc-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-zinc-400">
                        Email
                      </p>
                      <p className="font-medium text-gray-900 dark:text-white">
                        {userData.email}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Phone className="w-5 h-5 text-gray-600 dark:text-zinc-400 mt-0.5" />
                    <div>
                      <p className="text-sm text-gray-600 dark:text-zinc-400">
                        Phone
                      </p>
                      <p className="font-medium text-gray-900 dark:text-white">
                        {userData.phone}
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-gray-900 dark:text-white">
                    Selected Plan
                  </CardTitle>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      router.push(
                        buildOnboardingPath("/onboarding/select-plan", {
                          onboardingToken: effectiveToken,
                          planId: selectedPlan.id,
                          duration: selectedPlan.durationMonths,
                        }),
                      );
                    }}
                    className="text-primary hover:text-primary/90"
                  >
                    Change Plan
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-xl font-bold text-gray-900 dark:text-white">
                      {selectedPlan.name}
                    </h3>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      {selectedPlan.description}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-bold text-gray-900 dark:text-white">
                      {currencySymbol}
                      {selectedPlan.pricePerMonth}
                    </p>
                    <p className="text-sm text-gray-600 dark:text-zinc-400">
                      /month
                    </p>
                  </div>
                </div>
                <div className="mb-4">
                  <p className="text-sm text-gray-600 dark:text-zinc-400 mb-1.5">
                    Choose Billing Duration
                  </p>
                  <Select
                    value={String(selectedPlan.durationMonths)}
                    onValueChange={handleDurationChange}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select duration" />
                    </SelectTrigger>
                    <SelectContent>
                      {durationOptions.map((option) => (
                        <SelectItem
                          key={option.durationMonths}
                          value={String(option.durationMonths)}
                        >
                          {option.durationMonths}{" "}
                          {option.durationMonths === 1 ? "Month" : "Months"} -{" "}
                          {currencySymbol}
                          {option.pricePerMonth}/mo
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="bg-gray-50 dark:bg-black rounded-lg p-4 border border-gray-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">
                    <Calendar className="w-4 h-4" />
                    <span>
                      Duration: {selectedPlan.durationMonths}{" "}
                      {selectedPlan.durationMonths === 1 ? "Month" : "Months"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">
                    <Calendar className="w-4 h-4" />
                    <span>
                      Billing starts today and renews after selected duration
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="bg-linear-to-br from-primary/10 to-purple-500/10 border-primary/20">
              <CardHeader>
                <CardTitle className="text-gray-900 dark:text-white">
                  What Happens Next?
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ol className="space-y-3">
                  <li className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-sm font-semibold shrink-0">
                      1
                    </div>
                    <p className="text-sm text-gray-700 dark:text-zinc-300">
                      We create your tenant and administrator account
                    </p>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-sm font-semibold shrink-0">
                      2
                    </div>
                    <p className="text-sm text-gray-700 dark:text-zinc-300">
                      Access your dashboard and start setup
                    </p>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center text-sm font-semibold flex-shrink-0">
                      3
                    </div>
                    <p className="text-sm text-gray-700 dark:text-zinc-300">
                      Our team will contact you for onboarding support
                    </p>
                  </li>
                </ol>
              </CardContent>
            </Card>
          </div>

          <div>
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 sticky top-8">
              <CardHeader>
                <CardTitle className="text-gray-900 dark:text-white">
                  Order Summary
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-gray-600 dark:text-zinc-400">
                      {selectedPlan.name} Plan
                    </span>
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {currencySymbol}
                      {selectedPlan.pricePerMonth.toFixed(2)}/mo
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-600 dark:text-zinc-400">
                      Duration
                    </span>
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {selectedPlan.durationMonths}{" "}
                      {selectedPlan.durationMonths === 1 ? "Month" : "Months"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-600 dark:text-zinc-400">
                      Subtotal
                    </span>
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {currencySymbol}
                      {subtotal.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-gray-600 dark:text-zinc-400">
                      Tax (18%)
                    </span>
                    <span className="font-semibold text-gray-900 dark:text-white">
                      {currencySymbol}
                      {tax.toFixed(2)}
                    </span>
                  </div>
                  <div className="border-t border-gray-200 dark:border-zinc-800 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-bold text-gray-900 dark:text-white">
                        Total
                      </span>
                      <span className="text-2xl font-bold text-primary">
                        {currencySymbol}
                        {total.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-4 space-y-3">
                  <Badge className="w-full bg-green-100 text-green-800 dark:bg-green-950/30 dark:text-green-400 border-0 justify-center py-2">
                    <Check className="w-4 h-4 mr-1" />
                    Cancel anytime
                  </Badge>
                  <Badge className="w-full bg-blue-100 text-blue-800 dark:bg-blue-950/30 dark:text-blue-400 border-0 justify-center py-2">
                    <Check className="w-4 h-4 mr-1" />
                    Secure onboarding
                  </Badge>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        <div className="flex items-center justify-between mt-8">
          <Button
            variant="outline"
            onClick={handleBack}
            className="border-gray-300 dark:border-zinc-700"
          >
            <ArrowLeft className="mr-2 w-5 h-5" />
            Back
          </Button>
          <Button
            onClick={handleContinue}
            disabled={submitting}
            className="bg-primary hover:bg-primary/90 text-white px-8"
          >
            {submitting
              ? "Saving..."
              : total <= 0
                ? "Activate Free Plan"
                : "Continue to Payment"}
            <ArrowRight className="ml-2 w-5 h-5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
