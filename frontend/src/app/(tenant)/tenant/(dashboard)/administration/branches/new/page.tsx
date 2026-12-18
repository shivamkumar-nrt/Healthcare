import { buildSeoMetadata } from "@/lib/seo";
import { TenantAddressesSettings } from "@/components/tenant/features/settings/TenantAddressesSettings";

export const metadata = buildSeoMetadata({
  title: "Create Branch",
  description: "Review and manage create branch in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantAddressesSettings initialModalRoute="/administration/branches/new" />;
}
