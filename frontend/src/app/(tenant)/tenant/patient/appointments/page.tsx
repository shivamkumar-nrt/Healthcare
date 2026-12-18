import { buildSeoMetadata } from "@/lib/seo";
import { PatientAppointmentsPage } from "@/components/tenant/features/patient-portal/PatientAppointmentsPage";

export const metadata = buildSeoMetadata({
  title: "Appointments",
  description: "Access appointments through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientAppointmentsPage />;
}

