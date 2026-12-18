import { create } from "zustand";
import type { OnboardingPlanData, OnboardingUserData } from "@/lib/onboarding-storage";

interface OnboardingState {
  user: OnboardingUserData | null;
  plan: OnboardingPlanData | null;
  paymentMethod: string | null;
  onboardingToken: string | null;
  tenantSlug: string | null;
  setUser: (user: OnboardingUserData | null) => void;
  setPlan: (plan: OnboardingPlanData | null) => void;
  setPaymentMethod: (method: string) => void;
  setOnboardingToken: (token: string) => void;
  setTenantSlug: (slug: string) => void;
  clear: () => void;
}

export const useOnboardingStore = create<OnboardingState>()((set) => ({
  user: null,
  plan: null,
  paymentMethod: null,
  onboardingToken: null,
  tenantSlug: null,
  setUser: (user) => set({ user }),
  setPlan: (plan) => set({ plan }),
  setPaymentMethod: (paymentMethod) => set({ paymentMethod }),
  setOnboardingToken: (onboardingToken) => set({ onboardingToken }),
  setTenantSlug: (tenantSlug) => set({ tenantSlug }),
  clear: () =>
    set({
      user: null,
      plan: null,
      paymentMethod: null,
      onboardingToken: null,
      tenantSlug: null,
    }),
}));
