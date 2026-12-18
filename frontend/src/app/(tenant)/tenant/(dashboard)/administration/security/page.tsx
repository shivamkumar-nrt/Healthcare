import { buildSeoMetadata } from "@/lib/seo";
import { TenantSecuritySettings } from "@/components/tenant/features/settings/TenantSecuritySettings";

export const metadata = buildSeoMetadata({
  title: "Security",
  description: "Review and manage security in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantSecuritySettings />;
}

