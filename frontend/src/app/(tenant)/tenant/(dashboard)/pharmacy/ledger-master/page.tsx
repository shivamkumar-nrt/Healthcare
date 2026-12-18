import { buildSeoMetadata } from "@/lib/seo";
import { LedgerMasterPage } from "@/components/tenant/features/pharmacy/accounting/LedgerMasterPage";

export const metadata = buildSeoMetadata({
  title: "Ledger Master",
  description: "Maintain the chart of accounts for the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <LedgerMasterPage />;
}
