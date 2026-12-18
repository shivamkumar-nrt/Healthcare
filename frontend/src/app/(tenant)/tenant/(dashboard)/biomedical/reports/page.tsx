import { buildSeoMetadata } from "@/lib/seo";
import { BiomedicalReportsPage } from "@/components/tenant/features/biomedical/BiomedicalReportsPage";

export const metadata = buildSeoMetadata({
  title: "Biomedical Reports",
  description: "Biomedical Reports in the Biomedical Equipment workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BiomedicalReportsPage />;
}
