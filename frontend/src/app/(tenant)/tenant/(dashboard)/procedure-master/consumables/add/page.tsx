import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureConsumablesPage } from "@/components/tenant/features/procedures/ProcedureConsumablesPage";

export const metadata = buildSeoMetadata({
  title: "Create Consumable",
  description: "Review and manage create consumable in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedureConsumablesPage initialModalRoute="/procedure-master/consumables/add" />;
}
