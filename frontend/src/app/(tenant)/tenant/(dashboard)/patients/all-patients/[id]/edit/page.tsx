import { buildSeoMetadata } from "@/lib/seo";
import { CreatePatientPage } from "@/components/tenant/features/patients/CreatePatientPage";

export const metadata = buildSeoMetadata({
  title: "Edit Patient",
  description: "Review and manage edit all patient in the Patients workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <CreatePatientPage />;
}

