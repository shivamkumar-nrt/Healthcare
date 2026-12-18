import { buildSeoMetadata } from "@/lib/seo";
import { FinancialAnalysisPage } from "@/components/tenant/features/pharmacy/accounting/FinancialAnalysisPage";

export const metadata = buildSeoMetadata({
  title: "Financial Analysis",
  description: "Ratio analysis and cash flow for the Pharmacy books of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <FinancialAnalysisPage />;
}
