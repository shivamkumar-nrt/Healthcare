import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { PatientSetupPasswordPage } from "@/components/tenant/features/patient-portal/auth/PatientSetupPasswordPage";

export const metadata = buildSeoMetadata({
  title: "Setup Password",
  description: "Access setup password through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function PatientSetupPasswordRoute() {
  return (
    <Suspense fallback={null}>
      <PatientSetupPasswordPage />
    </Suspense>
  );
}

