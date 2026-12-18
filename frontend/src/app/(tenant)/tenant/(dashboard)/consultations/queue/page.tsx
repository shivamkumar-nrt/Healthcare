import { buildSeoMetadata } from "@/lib/seo";
import { ConsultationQueuePage } from "@/components/tenant/features/consultations/ConsultationQueuePage";

export const metadata = buildSeoMetadata({
  title: "Queue",
  description: "Review and manage queue in the Consultations workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <ConsultationQueuePage />;
}

