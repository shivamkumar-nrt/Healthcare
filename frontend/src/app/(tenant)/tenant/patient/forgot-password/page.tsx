import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { PatientForgotPasswordPage } from "@/components/tenant/features/patient-portal/auth/PatientForgotPasswordPage";

export const metadata = buildSeoMetadata({
  title: "Forgot Password",
  description: "Access forgot password through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function PatientForgotPasswordRoute() {
  return (
    <Suspense fallback={null}>
      <PatientForgotPasswordPage />
    </Suspense>
  );
}

