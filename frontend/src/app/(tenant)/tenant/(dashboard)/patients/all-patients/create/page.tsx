import { buildSeoMetadata } from "@/lib/seo";
import { CreatePatientPage } from "@/components/tenant/features/patients/CreatePatientPage";

export const metadata = buildSeoMetadata({
  title: "Add Patient",
  description: "Review and manage create all patient in the Patients workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CreatePatientPage />;
}

