"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";

import { Routes } from "@/config/routes";
import type {
  OnboardingPlanData,
  OnboardingUserData,
} from "@/lib/onboarding-storage";
import {
  onboardingService,
  type OnboardingResumePlan,
  type OnboardingResumeRegistration,
  type OnboardingResumeResponse,
} from "@/services/onboarding.service";

export function resolveOnboardingResumeRoute(currentStep: number): string {
  if (currentStep >= 5) {
    return Routes.OnboardingSuccess;
  }
  if (currentStep >= 4) {
    return Routes.OnboardingOverview;
  }
  if (currentStep >= 3) {
    return Routes.SelectPlan;
  }
  if (currentStep >= 2) {
    return Routes.OnboardingVerifyEmail;
  }
  return Routes.Register;
}

export function mapResumeRegistration(
  registration: OnboardingResumeRegistration,
): OnboardingUserData {
  return {
    facilityName: registration.facilityName,
    slug: registration.slug,
    firstName: registration.firstName,
    lastName: registration.lastName,
    email: registration.email,
    phone: registration.phone,
  };
}

export function mapResumeSelectedPlan(
  plan: OnboardingResumePlan | null | undefined,
): OnboardingPlanData | null {
  if (!plan) {
    return null;
  }

  return {
    id: plan.planId,
    name: plan.name,
    description: plan.description ?? "",
    pricePerMonth: plan.pricePerMonth,
    durationMonths: plan.durationMonths,
  };
}

export function useOnboardingResume() {
  const searchParams = useSearchParams();
  const [resumeDataState, setResumeDataState] = useState<{
    token: string;
    data: OnboardingResumeResponse;
  } | null>(
    null,
  );
  const [resumeErrorState, setResumeErrorState] = useState<{
    token: string;
    message: string;
  } | null>(null);

  const queryToken = searchParams.get("onboardingToken") ?? searchParams.get("challengeToken");
  const effectiveToken = useMemo(() => queryToken, [queryToken]);
  const hasOnboardingToken = Boolean(effectiveToken);

  useEffect(() => {
    if (!hasOnboardingToken || !effectiveToken) {
      return;
    }

    let active = true;

    void onboardingService
      .resume({ onboardingToken: effectiveToken })
      .then((response) => {
        if (!active) {
          return;
        }

        setResumeDataState({ token: effectiveToken, data: response });
        setResumeErrorState(null);
      })
      .catch((resumeError) => {
        if (!active) {
          return;
        }

        setResumeErrorState({
          token: effectiveToken,
          message:
            resumeError instanceof Error
              ? resumeError.message
              : "Failed to resume onboarding state.",
        });
        setResumeDataState(null);
      });

    return () => {
      active = false;
    };
  }, [effectiveToken, hasOnboardingToken]);

  const resumeData =
    hasOnboardingToken && resumeDataState?.token === effectiveToken
      ? resumeDataState.data
      : null;
  const error =
    hasOnboardingToken && resumeErrorState?.token === effectiveToken
      ? resumeErrorState.message
      : null;
  const loading = hasOnboardingToken && !resumeData && !error;

  return {
    effectiveToken,
    hasOnboardingToken,
    loading,
    error,
    resumeData,
  };
}
