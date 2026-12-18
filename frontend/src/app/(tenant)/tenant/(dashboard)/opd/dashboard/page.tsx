import { buildSeoMetadata } from "@/lib/seo";
import { OPDDashboardPage } from "@/components/tenant/features/opd/OPDDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Dashboard",
  description: "Review and manage dashboard in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <OPDDashboardPage />;
}

