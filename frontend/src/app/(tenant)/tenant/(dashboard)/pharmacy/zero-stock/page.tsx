import { buildSeoMetadata } from "@/lib/seo";
import { ZeroStockPage } from "@/components/tenant/features/pharmacy/stock/ZeroStockPage";

export const metadata = buildSeoMetadata({
  title: "Zero Stock",
  description: "Items out of stock or below their minimum level in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ZeroStockPage />;
}
