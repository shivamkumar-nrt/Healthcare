import { buildSeoMetadata } from "@/lib/seo";
import { TenantGeneralSettings } from "@/components/tenant/features/settings/TenantGeneralSettings";

export const metadata = buildSeoMetadata({
  title: "General",
  description: "Review and manage general in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantGeneralSettings />;
}

