import { buildSeoMetadata } from "@/lib/seo";
import { CreateClaimPage } from "@/components/tenant/features/insurance/CreateClaimPage";

export const metadata = buildSeoMetadata({
  title: "Create Claim",
  description: "Review and manage create claim in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CreateClaimPage />;
}

