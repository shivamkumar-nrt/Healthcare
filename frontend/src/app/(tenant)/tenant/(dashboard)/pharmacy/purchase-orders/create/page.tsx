import { buildSeoMetadata } from "@/lib/seo";
import { AddPurchaseOrderPage } from "@/components/tenant/features/pharmacy/AddPurchaseOrderPage";

export const metadata = buildSeoMetadata({
  title: "Create Purchase Order",
  description: "Review and manage create purchase order in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <AddPurchaseOrderPage />;
}

