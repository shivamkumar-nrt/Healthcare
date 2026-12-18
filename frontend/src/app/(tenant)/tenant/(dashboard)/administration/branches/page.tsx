import { buildSeoMetadata } from "@/lib/seo";
import { TenantAddressesSettings } from "@/components/tenant/features/settings/TenantAddressesSettings";

export const metadata = buildSeoMetadata({
  title: "Branches",
  description: "Review and manage branches in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantAddressesSettings />;
}

