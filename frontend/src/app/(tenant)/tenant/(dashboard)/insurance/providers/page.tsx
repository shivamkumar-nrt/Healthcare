import { buildSeoMetadata } from "@/lib/seo";
import { InsuranceProvidersPage } from "@/components/tenant/features/insurance/InsuranceProvidersPage";

export const metadata = buildSeoMetadata({
  title: "Insurance Providers",
  description: "Manage insurance provider masters in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <InsuranceProvidersPage />;
}
