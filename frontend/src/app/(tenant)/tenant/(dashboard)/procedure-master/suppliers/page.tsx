import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureInventorySuppliersPage } from "@/components/tenant/features/procedures/ProcedureInventorySuppliersPage";

export const metadata = buildSeoMetadata({
  title: "Suppliers",
  description: "Review and manage suppliers in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedureInventorySuppliersPage />;
}

