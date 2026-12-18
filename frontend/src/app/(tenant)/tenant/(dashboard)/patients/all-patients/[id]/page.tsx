import { buildSeoMetadata } from "@/lib/seo";
import { PatientJourneyPage } from "@/components/tenant/features/patients/journey/PatientJourneyPage";

export const metadata = buildSeoMetadata({
  title: "Patient Details",
  description: "Review and manage all patient details in the Patients workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PatientJourneyPage />;
}

