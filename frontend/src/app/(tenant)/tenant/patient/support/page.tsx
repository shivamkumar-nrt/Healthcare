import { buildSeoMetadata } from "@/lib/seo";
import { PatientSupportPage } from "@/components/tenant/features/patient-portal/PatientSupportPage";

export const metadata = buildSeoMetadata({
  title: "Support",
  description: "Access support through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientSupportPage />;
}

