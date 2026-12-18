"use client";

import { useOnboardingStore } from "@/stores/onboarding.store";

export const ONBOARDING_USER_KEY = "onboarding-flow";
export const ONBOARDING_PLAN_KEY = "onboarding-flow";

export interface OnboardingUserData {
  facilityName: string;
  slug: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export interface OnboardingPlanData {
  id: string;
  name: string;
  description: string;
  pricePerMonth: number;
  durationMonths: number;
}

const syncOnboardingUrlParams = (params: Record<string, string | null>) => {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  Object.entries(params).forEach(([key, value]) => {
    if (!value) {
      url.searchParams.delete(key);
      return;
    }
    url.searchParams.set(key, value);
  });
  const query = url.searchParams.toString();
  const next = query ? `${url.pathname}?${query}` : url.pathname;
  window.history.replaceState(window.history.state, "", next);
};

export const buildOnboardingPath = (
  path: string,
  params: Record<string, string | number | null | undefined>,
): string => {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === null || value === undefined || value === "") {
      return;
    }
    searchParams.set(key, String(value));
  });

  const query = searchParams.toString();
  return query ? `${path}?${query}` : path;
};

export const onboardingStorage = {
  getUser(): OnboardingUserData | null {
    return useOnboardingStore.getState().user;
  },

  setUser(data: OnboardingUserData | null): void {
    useOnboardingStore.getState().setUser(data);
    if (data) {
      useOnboardingStore.getState().setTenantSlug(data.slug);
    }
    syncOnboardingUrlParams({ slug: data?.slug || null });
  },

  getPlan(): OnboardingPlanData | null {
    return useOnboardingStore.getState().plan;
  },

  setPlan(data: OnboardingPlanData | null): void {
    useOnboardingStore.getState().setPlan(data);
    syncOnboardingUrlParams({
      planId: data?.id || null,
      duration: data ? String(data.durationMonths || "") : null,
    });
  },

  getPaymentMethod(): string | null {
    return useOnboardingStore.getState().paymentMethod;
  },

  setPaymentMethod(method: string): void {
    useOnboardingStore.getState().setPaymentMethod(method);
  },

  getOnboardingToken(): string | null {
    return useOnboardingStore.getState().onboardingToken;
  },

  setOnboardingToken(token: string): void {
    useOnboardingStore.getState().setOnboardingToken(token);
  },

  getTenantSlug(): string | null {
    return useOnboardingStore.getState().tenantSlug;
  },

  setTenantSlug(slug: string): void {
    useOnboardingStore.getState().setTenantSlug(slug);
  },

  clear(): void {
    useOnboardingStore.getState().clear();
    syncOnboardingUrlParams({
      slug: null,
      planId: null,
      duration: null,
    });
  },
};
