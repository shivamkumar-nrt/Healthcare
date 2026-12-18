import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import VerifyEmail from "@/components/admin/onboarding/VerifyEmail";

export const metadata = buildSeoMetadata({
  title: "Verify Email",
  description: "Complete verify email for your clinic workspace.",
});

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={null}>
      <VerifyEmail />
    </Suspense>
  );
}

