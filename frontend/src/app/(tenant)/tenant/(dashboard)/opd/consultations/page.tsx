import { buildSeoMetadata } from "@/lib/seo";
import { ConsultationsListPage } from "@/components/tenant/features/consultations/ConsultationsListPage";

export const metadata = buildSeoMetadata({
  title: "Consultations",
  description: "Review and manage consultations in the OPD workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ConsultationsListPage />;
}

