import { buildSeoMetadata } from "@/lib/seo";
import { NamedMedicalMastersPage } from "@/components/tenant/features/medical-masters/NamedMedicalMastersPage";

export const metadata = buildSeoMetadata({
  title: "Allergies",
  description: "Review and manage allergies in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersAllergiesRoute() {
  return (
    <NamedMedicalMastersPage
      title="Allergy Masters"
      tabLabel="Allergies"
      endpoint="allergies"
      singularLabel="Allergy"
    />
  );
}

