import { buildSeoMetadata } from "@/lib/seo";
import { PurchaseOrdersPage } from "@/components/tenant/features/pharmacy/PurchaseOrdersPage";

export const metadata = buildSeoMetadata({
  title: "Purchase Orders",
  description: "Review and manage purchase orders in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PurchaseOrdersPage />;
}

