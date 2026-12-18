import { buildSeoMetadata } from "@/lib/seo";
import { HospitalInsuranceMappingPage } from "@/components/tenant/features/insurance/HospitalInsuranceMappingPage";

export const metadata = buildSeoMetadata({
  title: "Hospital-Insurance Mapping",
  description: "Manage branch empanelment with insurers for cashless treatment in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <HospitalInsuranceMappingPage />;
}
