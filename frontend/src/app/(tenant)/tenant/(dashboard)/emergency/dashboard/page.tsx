import { buildSeoMetadata } from "@/lib/seo";
import { ERDashboardPage } from "@/components/tenant/features/emergency/ERDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Dashboard",
  description: "Review and manage dashboard in the Emergency workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ERDashboardPage />;
}

