import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureRoomMastersPage } from "@/components/tenant/features/procedures/ProcedureRoomMastersPage";

export const metadata = buildSeoMetadata({
  title: "Bed Features",
  description: "Review and manage bed features in the Hospital Infrastructure workspace of Klinivate EMR.",
  isProtected: true,
});

export default function HospitalBedFeatureMastersRoute() {
  return (
    <ProcedureRoomMastersPage
      title="Bed Feature Masters"
      tabLabel="Bed Features"
      category="bed_feature"
      singularLabel="Bed Feature"
    />
  );
}
