import { buildSeoMetadata } from "@/lib/seo";
import { BiomedicalSettingsPage } from "@/components/tenant/features/biomedical/BiomedicalSettingsPage";

export const metadata = buildSeoMetadata({
  title: "Biomedical Settings",
  description: "Biomedical Settings in the Biomedical Equipment workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <BiomedicalSettingsPage />;
}
