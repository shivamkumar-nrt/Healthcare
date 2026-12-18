import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import Success from "@/components/admin/onboarding/Success";

export const metadata = buildSeoMetadata({
  title: "Success",
  description: "Complete success for your clinic workspace.",
});

export default function SuccessPage() {
  return (
    <Suspense fallback={null}>
      <Success />
    </Suspense>
  );
}

