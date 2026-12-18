import { buildSeoMetadata } from "@/lib/seo";
import { PosSettingsPage } from "@/components/tenant/features/pharmacy/PosSettingsPage";

export const metadata = buildSeoMetadata({
  title: "POS Settings",
  description: "Review and manage pos settings in the Pharmacy workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <PosSettingsPage />;
}

