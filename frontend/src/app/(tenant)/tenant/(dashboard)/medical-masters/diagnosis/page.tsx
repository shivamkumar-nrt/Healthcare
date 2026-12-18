import { buildSeoMetadata } from "@/lib/seo";
import { DiagnosisMastersPage } from "@/components/tenant/features/medical-masters/DiagnosisMastersPage";

export const metadata = buildSeoMetadata({
  title: "Diagnosis",
  description: "Review and manage diagnosis in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersDiagnosisRoute() {
  return <DiagnosisMastersPage />;
}

