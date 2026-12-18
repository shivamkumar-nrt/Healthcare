import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { PatientLoginPage } from "@/components/tenant/features/patient-portal/auth/PatientLoginPage";

export const metadata = buildSeoMetadata({
  title: "Login",
  description: "Access login through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function PatientLoginRoute() {
  return (
    <Suspense fallback={null}>
      <PatientLoginPage />
    </Suspense>
  );
}

