import { buildSeoMetadata } from "@/lib/seo";
import { PrescriptionTemplatesMasterPage } from "@/components/tenant/features/medical-masters/PrescriptionTemplatesMasterPage";

export const metadata = buildSeoMetadata({
  title: "Prescription Templates",
  description: "Create and manage doctor-wise prescription templates in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersPrescriptionTemplatesRoute() {
  return <PrescriptionTemplatesMasterPage />;
}
