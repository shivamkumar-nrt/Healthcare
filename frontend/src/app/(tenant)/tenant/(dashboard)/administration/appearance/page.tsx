import { buildSeoMetadata } from "@/lib/seo";
import { AppearanceSettings } from "@/components/tenant/features/settings/AppearanceSettings";

export const metadata = buildSeoMetadata({
  title: "Appearance",
  description:
    "Set the typography, scale and calendar colours used across Klinivate EMR for this clinic.",
  isProtected: true,
});

export default function Page() {
  return <AppearanceSettings />;
}
