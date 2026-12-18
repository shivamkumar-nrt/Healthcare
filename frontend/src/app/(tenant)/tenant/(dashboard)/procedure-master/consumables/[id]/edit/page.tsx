import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureConsumablesPage } from "@/components/tenant/features/procedures/ProcedureConsumablesPage";

export const metadata = buildSeoMetadata({
  title: "Edit Consumable",
  description: "Review and manage edit consumable in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProcedureConsumablesPage initialModalRoute={`/procedure-master/consumables/${id}/edit`} />;
}
