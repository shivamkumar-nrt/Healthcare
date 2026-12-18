"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ArrowRight, ArrowLeft, Check, Star } from "lucide-react";
import { BrandMark } from "@/components/shared/BrandMark";
import { useTheme } from "@/contexts/ThemeContext";
import { buildOnboardingPath } from "@/lib/onboarding-storage";
import { resolveOnboardingResumeRoute, useOnboardingResume } from "@/lib/onboarding-resume";
import { plansService, type PlanEntity } from "@/services/plans.service";
import { onboardingService } from "@/services/onboarding.service";
import { hasVaryingMonthlyPrice, lowestMonthlyPrice } from "@/lib/plan-duration-options";
import { toast } from "sonner";

interface PlanViewModel {
  id: string;
  name: string;
  description: string;
  pricePerMonth: number;
  /** Longer durations are priced differently, so the card shows "from". */
  priceVaries: boolean;
  popular: boolean;
  features: string[];
  durationOptions: Array<{ durationMonths: number; pricePerMonth: number }>;
}

const toPlanViewModel = (plan: PlanEntity, mostPopularId: string): PlanViewModel => {
  const features =
    plan.features.map((feature) => feature.title).filter(Boolean).slice(0, 6) ||
    plan.popularFeatures.slice(0, 6);

  const basePrice = Number(plan.basePrice || 0);
  const durationOptions =
    plan.durationOptions?.length > 0
      ? [...plan.durationOptions].sort((a, b) => a.durationMonths - b.durationMonths)
      : [{ durationMonths: 1, pricePerMonth: basePrice }];

  return {
    id: plan.id,
    name: plan.name,
    description: plan.description ?? "",
    // The card advertises the cheapest monthly rate the plan offers, whatever
    // duration it comes with - not just the first option's price.
    pricePerMonth: lowestMonthlyPrice(durationOptions, basePrice),
    priceVaries: hasVaryingMonthlyPrice(durationOptions),
    popular: plan.id === mostPopularId,
    features:
      features.length > 0
        ? features
        : [
            "AI Prescription Assistant",
            "Digital Medical Records",
            "Appointment Scheduling",
            "Secure Data Storage",
          ],
    durationOptions,
  };
};

export default function SelectPlan() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appName, currencySymbol } = useTheme();
  const { effectiveToken, hasOnboardingToken, loading: loadingResume, resumeData } =
    useOnboardingResume();
  const [plans, setPlans] = useState<PlanViewModel[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [selectedDuration, setSelectedDuration] = useState<number>(1);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const loadPlans = async () => {
      try {
        setLoading(true);
        const rows = await plansService.getPublicPlans();
        if (!rows.length) {
          toast.error("No plans available right now.");
          return;
        }

        const mostPopularId = [...rows].sort(
          (a, b) => Number(b.totalSubscriptions || 0) - Number(a.totalSubscriptions || 0),
        )[0]?.id;

        const mapped = rows.map((plan) => toPlanViewModel(plan, mostPopularId));
        const requestedPlanId =
          searchParams.get("planId") ?? resumeData?.selectedPlan?.planId;
        const initialPlan = mapped.find((plan) => plan.id === requestedPlanId) ?? mapped[0];
        const requestedDuration = Number(
          searchParams.get("duration") ??
            resumeData?.selectedPlan?.durationMonths ??
            initialPlan.durationOptions[0]?.durationMonths,
        );
        const initialDuration =
          initialPlan.durationOptions.find((option) => option.durationMonths === requestedDuration)
            ?.durationMonths ?? initialPlan.durationOptions[0]?.durationMonths ?? 1;

        setPlans(mapped);
        setSelectedPlanId(initialPlan.id);
        setSelectedDuration(initialDuration);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load plans");
      } finally {
        setLoading(false);
      }
    };

    void loadPlans();
  }, [
    resumeData?.selectedPlan?.durationMonths,
    resumeData?.selectedPlan?.planId,
    searchParams,
  ]);

  useEffect(() => {
    if (loadingResume) {
      return;
    }

    if (!hasOnboardingToken) {
      router.replace("/onboarding/register");
      return;
    }

    if (resumeData && ![3, 4].includes(resumeData.currentStep)) {
      router.replace(
        buildOnboardingPath(resolveOnboardingResumeRoute(resumeData.currentStep), {
          onboardingToken: effectiveToken,
        }),
      );
    }
  }, [effectiveToken, hasOnboardingToken, loadingResume, resumeData, router]);

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? null,
    [plans, selectedPlanId],
  );

  const selectedDurationOption = useMemo(
    () =>
      selectedPlan?.durationOptions.find((option) => option.durationMonths === selectedDuration) ??
      selectedPlan?.durationOptions[0] ??
      null,
    [selectedPlan, selectedDuration],
  );

  const handleContinue = async () => {
    if (!selectedPlan || !selectedDurationOption) return;

    if (!effectiveToken) {
      toast.error("Onboarding session missing. Please verify your email again.");
      router.push("/onboarding/register");
      return;
    }

    try {
      setSubmitting(true);
      await onboardingService.selectPlan({
        onboardingToken: effectiveToken,
        planId: selectedPlan.id,
        durationMonths: selectedDurationOption.durationMonths,
      });

      router.push(
        buildOnboardingPath("/onboarding/overview", {
          onboardingToken: effectiveToken,
          planId: selectedPlan.id,
          duration: selectedDurationOption.durationMonths,
        }),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save selected plan",
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Steps 1-2 are behind the user by the time this page opens: the email is
  // verified and the clinic account already exists, so the signup form cannot
  // be filled in again. Back used to land on an empty step 1 (QA 12-Oct row
  // 31); it is now offered only when there is a review (step 4) to return to.
  const canGoBack = resumeData?.currentStep === 4 && Boolean(effectiveToken);

  const handleBack = () => {
    if (!canGoBack) return;
    router.push(
      buildOnboardingPath("/onboarding/overview", {
        onboardingToken: effectiveToken,
        planId: selectedPlanId || null,
        duration: selectedDuration || null,
      }),
    );
  };

  const handleSelectPlan = (planId: string) => {
    setSelectedPlanId(planId);
    const plan = plans.find((item) => item.id === planId);
    if (plan?.durationOptions?.length) {
      setSelectedDuration(plan.durationOptions[0].durationMonths);
    }
  };

  if (hasOnboardingToken && loadingResume) {
    return null;
  }

  return (
    <div className="min-h-screen bg-linear-to-b from-white to-gray-50 dark:from-black dark:to-zinc-950">
      <div className="border-b border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandMark className="w-8 h-8" />
              <span className="text-xl font-bold text-gray-900 dark:text-white">{appName}</span>
            </div>
            <div className="text-sm text-gray-600 dark:text-zinc-400">Step 3 of 5</div>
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
            <div className="w-10 h-10 rounded-full bg-primary text-white flex items-center justify-center font-semibold">
              3
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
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
            Choose Your Plan
          </h1>
          <p className="text-lg text-gray-600 dark:text-zinc-400 max-w-2xl mx-auto">
            Select the plan that best fits your hospital or clinic needs
          </p>
        </div>

        {loading ? (
          <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 mb-8">
            <CardContent className="py-12 text-center text-gray-600 dark:text-zinc-400">
              Loading plans...
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
              {plans.map((plan) => (
                <Card
                  key={plan.id}
                  className={`cursor-pointer transition-all ${
                    selectedPlanId === plan.id
                      ? "border-primary ring-2 ring-primary bg-white dark:bg-zinc-900"
                      : "border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-primary"
                  } ${plan.popular ? "relative scale-105" : ""}`}
                  onClick={() => handleSelectPlan(plan.id)}
                >
                  {plan.popular && (
                    <div className="absolute -top-4 left-1/2 -translate-x-1/2">
                      <Badge className="bg-primary text-white hover:bg-primary-hover">
                        <Star className="w-3 h-3 mr-1" />
                        Most Popular
                      </Badge>
                    </div>
                  )}
                  <CardHeader>
                    <CardTitle className="text-gray-900 dark:text-white">{plan.name}</CardTitle>
                    <CardDescription className="text-gray-600 dark:text-zinc-400">
                      {plan.description || "Suitable for healthcare teams"}
                    </CardDescription>
                    <div className="mt-4">
                      {plan.priceVaries && (
                        <span className="text-gray-600 dark:text-zinc-400">from </span>
                      )}
                      <span className="text-4xl font-bold text-gray-900 dark:text-white">
                        {currencySymbol}
                        {plan.pricePerMonth}
                      </span>
                      <span className="text-gray-600 dark:text-zinc-400">/month</span>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-3">
                      {plan.features.map((feature) => (
                        <li key={feature} className="flex items-start gap-2">
                          <Check className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                          <span className="text-sm text-gray-600 dark:text-zinc-400">
                            {feature}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ))}
            </div>

          </>
        )}

        <div className="flex items-center justify-between">
          {canGoBack ? (
            <Button variant="outline" onClick={handleBack} className="border-gray-300 dark:border-zinc-700">
              <ArrowLeft className="mr-2 w-5 h-5" />
              Back
            </Button>
          ) : (
            <span />
          )}
          <Button
            onClick={handleContinue}
            className="bg-primary hover:bg-primary-hover text-white px-8"
            disabled={!selectedPlan || submitting}
          >
            {submitting ? "Saving..." : "Continue to Review"}
            <ArrowRight className="ml-2 w-5 h-5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
