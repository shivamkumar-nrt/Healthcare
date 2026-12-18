import { buildSeoMetadata } from "@/lib/seo";
import { ProcedurePurchaseOrdersPage } from "@/components/tenant/features/procedures/ProcedurePurchaseOrdersPage";

export const metadata = buildSeoMetadata({
  title: "Edit Purchase Order",
  description: "Review and manage edit purchase order in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProcedurePurchaseOrdersPage initialModalRoute={`/procedure-master/purchase-orders/${id}/edit`} />;
}
