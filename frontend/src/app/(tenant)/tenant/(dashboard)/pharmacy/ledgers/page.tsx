import { buildSeoMetadata } from "@/lib/seo";
import { AllLedgersPage } from "@/components/tenant/features/pharmacy/accounting/AllLedgersPage";

export const metadata = buildSeoMetadata({
  title: "All Ledgers",
  description: "Open any ledger statement in the Pharmacy books of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <AllLedgersPage />;
}
