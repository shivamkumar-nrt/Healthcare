import { buildSeoMetadata } from "@/lib/seo";
import { ViewInvoicePage } from "@/components/tenant/features/billing/ViewInvoicePage";

export const metadata = buildSeoMetadata({
  title: "Invoice Details",
  description: "Review and manage invoice details in the Billing workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ViewInvoicePage />;
}

