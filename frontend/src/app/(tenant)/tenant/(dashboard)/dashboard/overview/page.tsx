import { buildSeoMetadata } from "@/lib/seo";
import { TenantDashboardHomePage } from "@/components/tenant/features/dashboard/TenantDashboardHomePage";

export const metadata = buildSeoMetadata({
  title: "Overview",
  description: "Review and manage overview in the Dashboard workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantDashboardHomePage />;
}

