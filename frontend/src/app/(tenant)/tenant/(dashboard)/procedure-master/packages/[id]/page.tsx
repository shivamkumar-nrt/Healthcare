import { buildSeoMetadata } from "@/lib/seo";
import { ProcedurePackagesPage } from "@/components/tenant/features/procedures/ProcedurePackagesPage";

export const metadata = buildSeoMetadata({
  title: "Package Details",
  description: "Review and manage package details in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProcedurePackagesPage initialModalRoute={`/procedure-master/packages/${id}`} />;
}
