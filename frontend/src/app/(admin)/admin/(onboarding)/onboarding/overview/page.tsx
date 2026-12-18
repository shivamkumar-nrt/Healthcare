import { buildSeoMetadata } from "@/lib/seo";
import { Suspense } from "react";
import Overview from "@/components/admin/onboarding/Overview";

export const metadata = buildSeoMetadata({
  title: "Overview",
  description: "Complete overview for your clinic workspace.",
});

export default function OverviewPage() {
  return (
    <Suspense fallback={null}>
      <Overview />
    </Suspense>
  );
}

