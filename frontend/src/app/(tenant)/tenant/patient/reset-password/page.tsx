import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import { PatientResetPasswordPage } from "@/components/tenant/features/patient-portal/auth/PatientResetPasswordPage";

export const metadata = buildSeoMetadata({
  title: "Reset Password",
  description: "Access reset password through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function PatientResetPasswordRoute() {
  return (
    <Suspense fallback={null}>
      <PatientResetPasswordPage />
    </Suspense>
  );
}

