import { buildSeoMetadata } from "@/lib/seo";
import { PatientAppointmentsPage } from "@/components/tenant/features/patients/PatientAppointmentsPage";

export const metadata = buildSeoMetadata({
  title: "All Patient Appointments",
  description: "Review and manage all patient appointments in the Patients workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PatientAppointmentsPage />;
}

