import { buildSeoMetadata } from "@/lib/seo";
import { LabDashboardPage } from "@/components/tenant/features/lab/LabDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Dashboard",
  description: "Review and manage dashboard in the Lab workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <LabDashboardPage />;
}

