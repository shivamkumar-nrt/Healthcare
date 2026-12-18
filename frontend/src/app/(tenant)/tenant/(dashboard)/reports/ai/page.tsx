import { buildSeoMetadata } from "@/lib/seo";
import { ReportsPage } from "@/components/tenant/features/reports/ReportsPage";

export const metadata = buildSeoMetadata({
  title: "AI Report",
  description:
    "Ask AI report questions and review structured insights in the Reports workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ReportsPage />;
}
