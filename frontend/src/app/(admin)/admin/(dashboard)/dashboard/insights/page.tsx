import { buildSeoMetadata } from "@/lib/seo";
import { DashboardHome } from "@/components/admin/pages/dashboard/DashboardHome";

export const metadata = buildSeoMetadata({
  title: "Insights",
  description: "Manage insights in the Dashboard area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <DashboardHome />;
}

