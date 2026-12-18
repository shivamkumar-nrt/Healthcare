import { buildSeoMetadata } from "@/lib/seo";
import { InvoicesListPage } from "@/components/tenant/features/billing/InvoicesListPage";

export const metadata = buildSeoMetadata({
  title: "Invoices",
  description: "Review and manage invoices in the Billing workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <InvoicesListPage />;
}

