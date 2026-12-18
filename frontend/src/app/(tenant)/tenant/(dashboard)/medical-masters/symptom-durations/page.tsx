import { buildSeoMetadata } from "@/lib/seo";
import { NamedMedicalMastersPage } from "@/components/tenant/features/medical-masters/NamedMedicalMastersPage";

export const metadata = buildSeoMetadata({
  title: "Symptom Durations",
  description: "Review and manage symptom durations in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersSymptomDurationsRoute() {
  return (
    <NamedMedicalMastersPage
      title="Symptom Duration Masters"
      tabLabel="Symptom Durations"
      endpoint="symptom-durations"
      singularLabel="Symptom duration"
    />
  );
}
