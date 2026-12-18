import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureCatalogPage } from "@/components/tenant/features/procedures/ProcedureCatalogPage";

export const metadata = buildSeoMetadata({
  title: "Catalog",
  description: "Review and manage catalog in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedureCatalogPage />;
}

