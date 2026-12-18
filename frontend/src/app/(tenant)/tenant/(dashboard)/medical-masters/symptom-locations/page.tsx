import { buildSeoMetadata } from "@/lib/seo";
import { NamedMedicalMastersPage } from "@/components/tenant/features/medical-masters/NamedMedicalMastersPage";

export const metadata = buildSeoMetadata({
  title: "Symptom Locations",
  description: "Review and manage symptom locations in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersSymptomLocationsRoute() {
  return (
    <NamedMedicalMastersPage
      title="Symptom Location Masters"
      tabLabel="Symptom Locations"
      endpoint="symptom-locations"
      singularLabel="Symptom location"
    />
  );
}
