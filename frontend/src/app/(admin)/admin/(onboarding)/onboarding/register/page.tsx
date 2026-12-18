import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import Register from "@/components/admin/onboarding/Register";

export const metadata = buildSeoMetadata({
  title: "Register",
  description: "Complete register for your clinic workspace.",
});

export default function RegisterPage() {
  return (
    <Suspense fallback={null}>
      <Register />
    </Suspense>
  );
}

