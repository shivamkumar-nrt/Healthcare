import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureEquipmentPage } from "@/components/tenant/features/procedures/ProcedureEquipmentPage";

export const metadata = buildSeoMetadata({
  title: "Edit Equipment",
  description: "Review and manage edit equipment in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProcedureEquipmentPage initialModalRoute={`/procedure-master/equipment/${id}/edit`} />;
}
