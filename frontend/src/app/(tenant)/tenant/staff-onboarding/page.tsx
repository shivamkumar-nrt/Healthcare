import { Suspense } from "react";
import { buildSeoMetadata } from "@/lib/seo";
import { StaffSelfOnboardingPage } from "@/components/tenant/features/team/staff-self-onboarding/StaffSelfOnboardingPage";

export const metadata = buildSeoMetadata({
  title: "Staff Onboarding",
  description:
    "Complete your staff onboarding for your clinic on Klinivate EMR.",
  isProtected: true,
});

export default function StaffOnboardingRoute() {
  return (
    <Suspense fallback={null}>
      <StaffSelfOnboardingPage />
    </Suspense>
  );
}
