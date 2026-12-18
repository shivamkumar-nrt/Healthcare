import { buildSeoMetadata } from "@/lib/seo";
import { PolicyPage } from "@/components/tenant/features/insurance/PolicyPage";

export const metadata = buildSeoMetadata({
  title: "Insurance Policies",
  description: "Manage insurance policy masters in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PolicyPage />;
}
