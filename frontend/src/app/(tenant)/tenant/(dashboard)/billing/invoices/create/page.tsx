import { buildSeoMetadata } from "@/lib/seo";
import { CreateInvoicePage } from "@/components/tenant/features/billing/CreateInvoicePage";

export const metadata = buildSeoMetadata({
  title: "Create Invoice",
  description: "Review and manage create invoice in the Billing workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CreateInvoicePage />;
}

