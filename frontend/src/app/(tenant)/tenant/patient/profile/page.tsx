import { buildSeoMetadata } from "@/lib/seo";
import { PatientProfilePage } from "@/components/tenant/features/patient-portal/PatientProfilePage";

export const metadata = buildSeoMetadata({
  title: "Profile",
  description: "Access profile through the secure Klinivate EMR patient portal.",
  isProtected: true,
});

export default function Page() {
  return <PatientProfilePage />;
}

