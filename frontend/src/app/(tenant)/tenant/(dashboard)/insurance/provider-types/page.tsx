import { buildSeoMetadata } from "@/lib/seo";
import { InsuranceProviderTypesPage } from "@/components/tenant/features/insurance/InsuranceProviderTypesPage";

export const metadata = buildSeoMetadata({
  title: "Insurance Provider Types",
  description: "Manage insurance provider type masters in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <InsuranceProviderTypesPage />;
}
