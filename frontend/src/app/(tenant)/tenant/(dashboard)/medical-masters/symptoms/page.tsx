import { buildSeoMetadata } from "@/lib/seo";
import { NamedMedicalMastersPage } from "@/components/tenant/features/medical-masters/NamedMedicalMastersPage";

export const metadata = buildSeoMetadata({
  title: "Symptoms",
  description: "Review and manage symptoms in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersSymptomsRoute() {
  return (
    <NamedMedicalMastersPage
      title="Symptom Masters"
      tabLabel="Symptoms"
      endpoint="symptoms"
      singularLabel="Symptom"
    />
  );
}

