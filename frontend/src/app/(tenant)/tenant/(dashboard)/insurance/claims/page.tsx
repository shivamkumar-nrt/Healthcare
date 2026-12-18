import { buildSeoMetadata } from "@/lib/seo";
import { ClaimsListPage } from "@/components/tenant/features/insurance/ClaimsListPage";

export const metadata = buildSeoMetadata({
  title: "Claims",
  description: "Review and manage claims in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ClaimsListPage />;
}

