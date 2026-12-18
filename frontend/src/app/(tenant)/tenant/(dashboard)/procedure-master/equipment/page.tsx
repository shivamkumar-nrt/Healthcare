import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureEquipmentPage } from "@/components/tenant/features/procedures/ProcedureEquipmentPage";

export const metadata = buildSeoMetadata({
  title: "Equipment",
  description: "Review and manage equipment in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ProcedureEquipmentPage />;
}

