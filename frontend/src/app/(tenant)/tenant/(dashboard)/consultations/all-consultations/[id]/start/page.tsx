import { buildSeoMetadata } from "@/lib/seo";
import { StartConsultationPage } from "@/components/tenant/features/consultations/StartConsultationPage";

export const metadata = buildSeoMetadata({
  title: "All Consultation Start",
  description: "Review and manage all consultation start in the Consultations workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <StartConsultationPage />;
}

