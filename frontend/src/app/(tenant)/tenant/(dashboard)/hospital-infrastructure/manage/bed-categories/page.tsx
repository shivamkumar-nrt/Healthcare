import { buildSeoMetadata } from "@/lib/seo";
import { ProcedureRoomMastersPage } from "@/components/tenant/features/procedures/ProcedureRoomMastersPage";

export const metadata = buildSeoMetadata({
  title: "Bed Categories",
  description: "Review and manage bed categories in the Hospital Infrastructure workspace of Klinivate EMR.",
  isProtected: true,
});

export default function HospitalBedCategoryMastersRoute() {
  return (
    <ProcedureRoomMastersPage
      title="Bed Category Masters"
      tabLabel="Bed Categories"
      category="bed_category"
      singularLabel="Bed Category"
    />
  );
}
