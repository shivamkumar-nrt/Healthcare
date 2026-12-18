import { buildSeoMetadata } from "@/lib/seo";
import { ViewConsultationPage } from "@/components/tenant/features/consultations/ViewConsultationPage";

export const metadata = buildSeoMetadata({
  title: "Consultation View",
  description: "Review and manage consultation view in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ViewConsultationPage />;
}

