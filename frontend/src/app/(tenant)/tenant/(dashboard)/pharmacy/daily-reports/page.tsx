import { buildSeoMetadata } from "@/lib/seo";
import { DailyReportsPage } from "@/components/tenant/features/pharmacy/reports/DailyReportsPage";

export const metadata = buildSeoMetadata({
  title: "Daily Reports",
  description: "The everyday operational pack for the Pharmacy in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <DailyReportsPage />;
}
