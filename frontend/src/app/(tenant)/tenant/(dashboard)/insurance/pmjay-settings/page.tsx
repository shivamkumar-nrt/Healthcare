import { buildSeoMetadata } from "@/lib/seo";
import { PmjaySettingsPage } from "@/components/tenant/features/insurance/PmjaySettingsPage";

export const metadata = buildSeoMetadata({
  title: "PM-JAY Settings",
  description: "Configure PM-JAY (Ayushman Bharat) integration per branch in the Insurance workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <PmjaySettingsPage />;
}
