import { buildSeoMetadata } from "@/lib/seo";
import { ViewClaimPage } from "@/components/tenant/features/insurance/ViewClaimPage";

export const metadata = buildSeoMetadata({
  title: "Claim Details",
  description: "Review and manage claim details in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ViewClaimPage />;
}

