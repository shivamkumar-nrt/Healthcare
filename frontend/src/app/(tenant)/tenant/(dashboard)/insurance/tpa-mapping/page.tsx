import { buildSeoMetadata } from "@/lib/seo";
import { InsuranceTpaMappingPage } from "@/components/tenant/features/insurance/InsuranceTpaMappingPage";

export const metadata = buildSeoMetadata({
  title: "Insurance-TPA Mapping",
  description: "Manage which TPA administers each insurer's claims in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <InsuranceTpaMappingPage />;
}
