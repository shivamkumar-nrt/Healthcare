import { buildSeoMetadata } from "@/lib/seo";
import { AiProviderSettings } from "@/components/admin/pages/settings/AiProviderSettings";

export const metadata = buildSeoMetadata({
  title: "AI Providers",
  description: "Manage AI provider credentials in the Settings area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <AiProviderSettings />;
}
