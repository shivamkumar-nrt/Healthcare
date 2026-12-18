import { buildSeoMetadata } from "@/lib/seo";
import { StartConsultationPage } from "@/components/tenant/features/consultations/StartConsultationPage";

export const metadata = buildSeoMetadata({
  title: "Consultation Start",
  description: "Review and manage consultation start in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <StartConsultationPage />;
}

