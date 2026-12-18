import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureInventorySuppliersPage } from "@/components/tenant/features/procedures/ProcedureInventorySuppliersPage";

export const metadata = buildSeoMetadata({
  title: "Edit Supplier",
  description: "Review and manage edit supplier in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProcedureInventorySuppliersPage initialModalRoute={`/procedure-master/suppliers/${id}/edit`} />;
}
