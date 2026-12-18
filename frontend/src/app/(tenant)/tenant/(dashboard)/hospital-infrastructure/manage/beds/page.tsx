import { buildSeoMetadata } from "@/lib/seo";
import { HospitalBedsPage } from "@/components/tenant/features/procedures/HospitalBedsPage";

export const metadata = buildSeoMetadata({
  title: "Beds",
  description: "Manage beds in the Hospital Infrastructure hierarchy of Klinivate EMR.",
  isProtected: true,
});

export default function ProcedureRoomBedMastersRoute() {
  return <HospitalBedsPage />;
}
