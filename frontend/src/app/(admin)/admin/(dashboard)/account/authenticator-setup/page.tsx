import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import AuthenticatorSetup from "@/components/admin/pages/auth/AuthenticatorSetup";

export const metadata = buildSeoMetadata({
  title: "Authenticator Setup",
  description: "Manage authenticator setup in the Account area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return (
    <Suspense fallback={null}>
      <AuthenticatorSetup managed />
    </Suspense>
  );
}

