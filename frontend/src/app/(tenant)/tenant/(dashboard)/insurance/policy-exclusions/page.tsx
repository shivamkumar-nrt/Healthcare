import { buildSeoMetadata } from "@/lib/seo";
import { PolicyExclusionPage } from "@/components/tenant/features/insurance/PolicyExclusionPage";

export const metadata = buildSeoMetadata({
  title: "Policy Exclusions",
  description: "Track what is explicitly not covered under each insurance policy in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PolicyExclusionPage />;
}
