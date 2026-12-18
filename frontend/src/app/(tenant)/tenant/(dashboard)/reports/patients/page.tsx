import { buildSeoMetadata } from "@/lib/seo";
import { ReportsPage } from "@/components/tenant/features/reports/ReportsPage";

export const metadata = buildSeoMetadata({
  title: "Patients",
  description: "Review and manage patients in the Reports workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ReportsPage />;
}

