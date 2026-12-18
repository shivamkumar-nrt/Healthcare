import { buildSeoMetadata } from "@/lib/seo";
import { DutiesAndTaxesPage } from "@/components/tenant/features/pharmacy/accounting/DutiesAndTaxesPage";

export const metadata = buildSeoMetadata({
  title: "Duties & Taxes",
  description: "Track GST ledger balances in the Pharmacy books of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <DutiesAndTaxesPage />;
}
