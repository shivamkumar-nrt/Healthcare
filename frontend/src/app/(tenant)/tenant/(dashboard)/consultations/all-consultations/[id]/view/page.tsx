import { buildSeoMetadata } from "@/lib/seo";
import { ViewConsultationPage } from "@/components/tenant/features/consultations/ViewConsultationPage";

export const metadata = buildSeoMetadata({
  title: "All Consultation View",
  description: "Review and manage all consultation view in the Consultations workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ViewConsultationPage />;
}

