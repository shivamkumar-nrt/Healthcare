import { buildSeoMetadata } from "@/lib/seo";
import { NamedMedicalMastersPage } from "@/components/tenant/features/medical-masters/NamedMedicalMastersPage";

export const metadata = buildSeoMetadata({
  title: "Post Op Instructions",
  description: "Review and manage post op instructions in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersPostOpInstructionsRoute() {
  return (
    <NamedMedicalMastersPage
      title="Post-Op Instruction Masters"
      tabLabel="Post-Op Instructions"
      endpoint="post-op-instructions"
      singularLabel="Post-Op Instruction"
    />
  );
}

