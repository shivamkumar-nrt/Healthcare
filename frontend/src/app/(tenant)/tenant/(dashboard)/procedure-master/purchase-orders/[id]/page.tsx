import { buildSeoMetadata } from "@/lib/seo";
import { ProcedurePurchaseOrdersPage } from "@/components/tenant/features/procedures/ProcedurePurchaseOrdersPage";

export const metadata = buildSeoMetadata({
  title: "Purchase Order Details",
  description: "Review and manage purchase order details in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProcedurePurchaseOrdersPage initialModalRoute={`/procedure-master/purchase-orders/${id}`} />;
}
