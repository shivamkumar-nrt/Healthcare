import { ProcedureRoomMastersPage } from "@/components/tenant/features/procedures/ProcedureRoomMastersPage";

export default function ProcedureRoomTypeMastersRoute() {
  return (
    <ProcedureRoomMastersPage
      title="Room Type Masters"
      tabLabel="Room Types"
      category="room_type"
      singularLabel="Room Type"
    />
  );
}
