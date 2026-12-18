import { buildSeoMetadata } from "@/lib/seo";
import { ServicesMastersPage } from "@/components/tenant/features/services/ServicesMastersPage";

export const metadata = buildSeoMetadata({
  title: "Services",
  description:
    "Review and manage consultation and procedure services in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersServicesRoute() {
  return <ServicesMastersPage />;
}
