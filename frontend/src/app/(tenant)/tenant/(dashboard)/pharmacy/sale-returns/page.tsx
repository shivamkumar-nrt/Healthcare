import { buildSeoMetadata } from "@/lib/seo";
import { SaleReturnsPage } from "@/components/tenant/features/pharmacy/transactions/SaleReturnsPage";

export const metadata = buildSeoMetadata({
  title: "Sales Returns",
  description: "The credit note register for goods taken back over the counter in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <SaleReturnsPage />;
}
