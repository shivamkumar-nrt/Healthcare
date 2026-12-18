import { buildSeoMetadata } from "@/lib/seo";
import { PurchaseChallanPage } from "@/components/tenant/features/pharmacy/transactions/PurchaseChallanPage";

export const metadata = buildSeoMetadata({
  title: "Challan",
  description: "Track deliveries that have arrived without a supplier bill in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PurchaseChallanPage />;
}
