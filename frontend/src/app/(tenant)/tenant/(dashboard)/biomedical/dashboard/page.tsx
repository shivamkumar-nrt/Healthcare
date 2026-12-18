import { buildSeoMetadata } from "@/lib/seo";
import { BiomedicalDashboardPage } from "@/components/tenant/features/biomedical/BiomedicalDashboardPage";

export const metadata = buildSeoMetadata({
  title: "Equipment Dashboard",
  description: "Equipment Dashboard in the Biomedical Equipment workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BiomedicalDashboardPage />;
}
