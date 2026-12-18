import { buildSeoMetadata } from "@/lib/seo";
import { NamedMedicalMastersPage } from "@/components/tenant/features/medical-masters/NamedMedicalMastersPage";

export const metadata = buildSeoMetadata({
  title: "Pre Op Checklists",
  description: "Review and manage pre op checklists in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersPreOpChecklistsRoute() {
  return (
    <NamedMedicalMastersPage
      title="Pre-Op Checklist Masters"
      tabLabel="Pre-Op Checklist"
      endpoint="pre-op-checklists"
      singularLabel="Pre-Op Checklist"
    />
  );
}

