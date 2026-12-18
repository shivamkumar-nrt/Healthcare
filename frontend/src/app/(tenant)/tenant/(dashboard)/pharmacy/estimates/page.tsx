import { buildSeoMetadata } from "@/lib/seo";
import { EstimatesPage } from "@/components/tenant/features/pharmacy/transactions/EstimatesPage";

export const metadata = buildSeoMetadata({
  title: "Estimates",
  description: "Priced baskets quoted but not yet billed in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <EstimatesPage />;
}
