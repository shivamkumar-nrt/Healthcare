import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureConsumablesPage } from "@/components/tenant/features/procedures/ProcedureConsumablesPage";

export const metadata = buildSeoMetadata({
  title: "Consumables",
  description: "Review and manage consumables in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedureConsumablesPage />;
}

