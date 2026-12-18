import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureCatalogPage } from "@/components/tenant/features/procedures/ProcedureCatalogPage";

export const metadata = buildSeoMetadata({
  title: "Catalog Details",
  description: "Review and manage catalog details in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProcedureCatalogPage initialModalRoute={`/procedures/catalog/${id}`} />;
}
