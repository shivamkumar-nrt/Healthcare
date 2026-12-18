import { buildSeoMetadata } from "@/lib/seo";
import { ProcedurePurchaseOrdersPage } from "@/components/tenant/features/procedures/ProcedurePurchaseOrdersPage";

export const metadata = buildSeoMetadata({
  title: "Create Purchase Order",
  description: "Review and manage create purchase order in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedurePurchaseOrdersPage initialModalRoute="/procedure-master/purchase-orders/add" />;
}
