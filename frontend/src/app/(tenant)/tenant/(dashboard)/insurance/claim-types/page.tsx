import { buildSeoMetadata } from "@/lib/seo";
import { ClaimTypesPage } from "@/components/tenant/features/insurance/ClaimTypesPage";

export const metadata = buildSeoMetadata({
  title: "Claim Types",
  description: "Manage claim type masters in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ClaimTypesPage />;
}
