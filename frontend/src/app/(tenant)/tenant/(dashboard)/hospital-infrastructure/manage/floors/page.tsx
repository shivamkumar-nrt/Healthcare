import { buildSeoMetadata } from "@/lib/seo";
import { HospitalFloorsPage } from "@/components/tenant/features/procedures/HospitalFloorsPage";

export const metadata = buildSeoMetadata({
  title: "Floors",
  description: "Manage floors in the Hospital Infrastructure hierarchy of Klinivate EMR.",
  isProtected: true,
});

export default function ProcedureRoomFloorMastersRoute() {
  return <HospitalFloorsPage />;
}
