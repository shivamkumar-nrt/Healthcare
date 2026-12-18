import { buildSeoMetadata } from "@/lib/seo";
import { SecuritySettings } from "@/components/admin/pages/settings/SecuritySettings";

export const metadata = buildSeoMetadata({
  title: "Security",
  description: "Manage security in the Settings area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <SecuritySettings />;
}

