import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureCatalogPage } from "@/components/tenant/features/procedures/ProcedureCatalogPage";

export const metadata = buildSeoMetadata({
  title: "Edit Catalog",
  description: "Review and manage edit catalog in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProcedureCatalogPage initialModalRoute={`/procedures/catalog/${id}/edit`} />;
}
