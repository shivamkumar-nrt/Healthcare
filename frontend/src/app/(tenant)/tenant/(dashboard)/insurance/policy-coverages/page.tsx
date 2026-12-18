import { buildSeoMetadata } from "@/lib/seo";
import { PolicyCoveragePage } from "@/components/tenant/features/insurance/PolicyCoveragePage";

export const metadata = buildSeoMetadata({
  title: "Policy Coverage",
  description: "Configure per-category coverage limits and conditions for each insurance policy in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PolicyCoveragePage />;
}
