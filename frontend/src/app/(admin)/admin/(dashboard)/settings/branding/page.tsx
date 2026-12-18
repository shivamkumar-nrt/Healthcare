import { buildSeoMetadata } from "@/lib/seo";
import { BrandingSettings } from "@/components/admin/pages/settings/BrandingSettings";

export const metadata = buildSeoMetadata({
  title: "Branding",
  description: "Manage branding in the Settings area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <BrandingSettings />;
}

