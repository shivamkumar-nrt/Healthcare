import { buildSeoMetadata } from "@/lib/seo";
import { LabReportSettingsPage } from "@/components/tenant/features/lab/LabReportSettingsPage";

export const metadata = buildSeoMetadata({
  title: "Lab Report Settings",
  description: "Set the colour and contact details printed on lab reports in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <LabReportSettingsPage />;
}
