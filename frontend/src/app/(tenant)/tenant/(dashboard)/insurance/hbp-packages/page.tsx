import { buildSeoMetadata } from "@/lib/seo";
import { HbpPackagesPage } from "@/components/tenant/features/insurance/HbpPackagesPage";

export const metadata = buildSeoMetadata({
  title: "HBP Packages",
  description: "Manage HBP package masters in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <HbpPackagesPage />;
}
