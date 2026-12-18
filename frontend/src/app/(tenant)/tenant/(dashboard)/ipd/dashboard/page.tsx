import { buildSeoMetadata } from "@/lib/seo";
import { IPDDashboardPage } from "@/components/tenant/features/ipd/IPDDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Dashboard",
  description: "Review and manage dashboard in the IPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <IPDDashboardPage />;
}

