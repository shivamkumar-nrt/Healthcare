import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureRoomMastersPage } from "@/components/tenant/features/procedures/ProcedureRoomMastersPage";

export const metadata = buildSeoMetadata({
  title: "Room Statuses",
  description: "Review and manage room statuses in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function ProcedureRoomStatusMastersRoute() {
  return (
    <ProcedureRoomMastersPage
      title="Room Status Masters"
      tabLabel="Room Statuses"
      category="room_status"
      singularLabel="Room Status"
    />
  );
}
