import { buildSeoMetadata } from "@/lib/seo";
import { MaintenancePage } from "@/components/tenant/features/biomedical/MaintenancePage";

export const metadata = buildSeoMetadata({
  title: "PM & Calibration",
  description: "PM & Calibration in the Biomedical Equipment workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <MaintenancePage />;
}
