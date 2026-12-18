import { buildSeoMetadata } from "@/lib/seo";
import { VingsSettingsPage } from "@/components/tenant/features/insurance/VingsSettingsPage";

export const metadata = buildSeoMetadata({
  title: "Vidal VINGS Settings",
  description: "Configure Vidal Health VINGS integration and TPA processing settings per branch in Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <VingsSettingsPage />;
}
