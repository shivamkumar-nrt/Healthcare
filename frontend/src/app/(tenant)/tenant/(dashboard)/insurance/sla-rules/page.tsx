import { buildSeoMetadata } from "@/lib/seo";
import { SlaRulesPage } from "@/components/tenant/features/insurance/SlaRulesPage";

export const metadata = buildSeoMetadata({
  title: "SLA / TAT Rules",
  description: "Configure turnaround-time expectations per insurer, TPA, and transaction type in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SlaRulesPage />;
}
