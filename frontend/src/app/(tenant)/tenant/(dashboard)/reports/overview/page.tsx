import { buildSeoMetadata } from "@/lib/seo";
import { ReportsPage } from "@/components/tenant/features/reports/ReportsPage";

export const metadata = buildSeoMetadata({
  title: "Overview",
  description: "Review and manage overview in the Reports workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ReportsPage />;
}

