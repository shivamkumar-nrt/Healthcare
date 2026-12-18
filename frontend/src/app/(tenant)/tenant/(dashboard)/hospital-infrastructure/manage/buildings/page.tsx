import { buildSeoMetadata } from "@/lib/seo";
import { HospitalBuildingsPage } from "@/components/tenant/features/procedures/HospitalBuildingsPage";

export const metadata = buildSeoMetadata({
  title: "Buildings",
  description: "Manage buildings in the Hospital Infrastructure hierarchy of Klinivate EMR.",
  isProtected: true,
});

export default function ProcedureRoomBuildingMastersRoute() {
  return <HospitalBuildingsPage />;
}
