import { buildSeoMetadata } from "@/lib/seo";
import { PatientPrescriptionsPage } from "@/components/tenant/features/patient-portal/PatientPrescriptionsPage";

export const metadata = buildSeoMetadata({
  title: "Prescriptions",
  description: "Access prescriptions through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientPrescriptionsPage />;
}

