import { buildSeoMetadata } from "@/lib/seo";
import { CompanyStockPage } from "@/components/tenant/features/pharmacy/stock/CompanyStockPage";

export const metadata = buildSeoMetadata({
  title: "Company Stock",
  description: "Stock position grouped by manufacturer in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CompanyStockPage />;
}
