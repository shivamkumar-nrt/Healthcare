import { buildSeoMetadata } from "@/lib/seo";
import { StockManagementPage } from "@/components/tenant/features/pharmacy/StockManagementPage";

export const metadata = buildSeoMetadata({
  title: "Stock",
  description: "Review and manage stock in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <StockManagementPage />;
}

