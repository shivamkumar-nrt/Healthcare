import { buildSeoMetadata } from "@/lib/seo";
import { HospitalWardsPage } from "@/components/tenant/features/procedures/HospitalWardsPage";

export const metadata = buildSeoMetadata({
  title: "Wards",
  description: "Manage wards in the Hospital Infrastructure hierarchy of Klinivate EMR.",
  isProtected: true,
});

export default function ProcedureRoomWardMastersRoute() {
  return <HospitalWardsPage />;
}
