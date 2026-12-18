import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureRoomMastersPage } from "@/components/tenant/features/procedures/ProcedureRoomMastersPage";

export const metadata = buildSeoMetadata({
  title: "Equipment Statuses",
  description: "Review and manage equipment statuses in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function ProcedureRoomEquipmentStatusMastersRoute() {
  return (
    <ProcedureRoomMastersPage
      title="Equipment Status Masters"
      tabLabel="Equipment Statuses"
      category="equipment_status"
      singularLabel="Equipment Status"
    />
  );
}
