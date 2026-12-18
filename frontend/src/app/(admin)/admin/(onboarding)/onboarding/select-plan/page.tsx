import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import SelectPlan from "@/components/admin/onboarding/SelectPlan";

export const metadata = buildSeoMetadata({
  title: "Select Plan",
  description: "Complete select plan for your clinic workspace.",
});

export default function SelectPlanPage() {
  return (
    <Suspense fallback={null}>
      <SelectPlan />
    </Suspense>
  );
}

