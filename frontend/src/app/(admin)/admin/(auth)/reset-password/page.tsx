import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import ResetPassword from "@/components/admin/pages/auth/ResetPassword";

export const metadata = buildSeoMetadata({
  title: "Reset Password",
  description: "Securely access reset password.",
  isProtected: true,
});

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetPassword />
    </Suspense>
  );
}

