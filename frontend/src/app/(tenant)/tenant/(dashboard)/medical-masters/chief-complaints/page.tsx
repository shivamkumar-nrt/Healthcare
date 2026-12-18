import { buildSeoMetadata } from "@/lib/seo";
import { NamedMedicalMastersPage } from "@/components/tenant/features/medical-masters/NamedMedicalMastersPage";

export const metadata = buildSeoMetadata({
  title: "Chief Complaints",
  description: "Review and manage chief complaints in the Medical Masters workspace of Klinivate EMR.",
  isProtected: true,
});

export default function MedicalMastersChiefComplaintsRoute() {
  return (
    <NamedMedicalMastersPage
      title="Chief Complaint Masters"
      tabLabel="Chief Complaints"
      endpoint="chief-complaints"
      singularLabel="Chief Complaint"
    />
  );
}

