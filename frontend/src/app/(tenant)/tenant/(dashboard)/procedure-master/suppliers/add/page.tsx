import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureInventorySuppliersPage } from "@/components/tenant/features/procedures/ProcedureInventorySuppliersPage";

export const metadata = buildSeoMetadata({
  title: "Create Supplier",
  description: "Review and manage create supplier in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedureInventorySuppliersPage initialModalRoute="/procedure-master/suppliers/add" />;
}
