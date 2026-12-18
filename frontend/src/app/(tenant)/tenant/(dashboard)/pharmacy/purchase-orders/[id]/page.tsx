import { buildSeoMetadata } from "@/lib/seo";
import { ViewPurchaseOrderPage } from "@/components/tenant/features/pharmacy/ViewPurchaseOrderPage";

export const metadata = buildSeoMetadata({
  title: "Purchase Order Details",
  description: "Review and manage purchase order details in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ViewPurchaseOrderPage />;
}

