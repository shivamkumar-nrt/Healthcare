import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureRoomMastersPage } from "@/components/tenant/features/procedures/ProcedureRoomMastersPage";

export const metadata = buildSeoMetadata({
  title: "Room Features",
  description: "Review and manage room features in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function ProcedureRoomFeatureMastersRoute() {
  return (
    <ProcedureRoomMastersPage
      title="Room Feature Masters"
      tabLabel="Room Features"
      category="room_feature"
      singularLabel="Room Feature"
    />
  );
}
