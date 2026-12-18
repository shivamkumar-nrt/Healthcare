import { buildSeoMetadata } from "@/lib/seo";
import { PharmacyDashboardPage } from "@/components/tenant/features/pharmacy/PharmacyDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Dashboard",
  description: "Review and manage dashboard in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PharmacyDashboardPage />;
}

