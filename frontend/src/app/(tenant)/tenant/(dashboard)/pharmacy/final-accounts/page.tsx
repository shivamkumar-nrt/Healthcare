import { buildSeoMetadata } from "@/lib/seo";
import { FinalAccountsPage } from "@/components/tenant/features/pharmacy/accounting/FinalAccountsPage";

export const metadata = buildSeoMetadata({
  title: "Final Accounts",
  description: "Trading account, profit and loss, and balance sheet for the Pharmacy in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <FinalAccountsPage />;
}
