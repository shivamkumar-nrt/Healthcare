import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import OtpVerification from "@/components/admin/pages/auth/OtpVerification";

export const metadata = buildSeoMetadata({
  title: "OTP Verification",
  description: "Securely access otp verification.",
  isProtected: true,
});

export default function OtpVerificationPage() {
  return (
    <Suspense fallback={null}>
      <OtpVerification />
    </Suspense>
  );
}

