import { buildSeoMetadata } from "@/lib/seo";
import { ComplaintsPage } from "@/components/tenant/features/biomedical/ComplaintsPage";

export const metadata = buildSeoMetadata({
  title: "Breakdown Complaints",
  description: "Breakdown Complaints in the Biomedical Equipment workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ComplaintsPage />;
}
