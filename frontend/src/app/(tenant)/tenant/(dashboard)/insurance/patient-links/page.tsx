import { buildSeoMetadata } from "@/lib/seo";
import { PatientInsuranceLinkPage } from "@/components/tenant/features/insurance/PatientInsuranceLinkPage";

export const metadata = buildSeoMetadata({
  title: "Patient Insurance",
  description: "Link patients to their insurance cards (Ayushman Bharat, private insurers, etc) in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PatientInsuranceLinkPage />;
}
