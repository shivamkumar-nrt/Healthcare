import { buildSeoMetadata } from "@/lib/seo";
import { HospitalInfrastructureLanding } from "@/components/tenant/features/procedures/HospitalInfrastructureLanding";

export const metadata = buildSeoMetadata({
  title: "Hospital Infrastructure",
  description: "Manage buildings, floors, wards, rooms and beds in Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <HospitalInfrastructureLanding />;
}
