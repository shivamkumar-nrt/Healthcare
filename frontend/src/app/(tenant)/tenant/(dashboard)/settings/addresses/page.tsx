import { buildSeoMetadata } from "@/lib/seo";
import { TenantAddressesSettings } from "@/components/tenant/features/settings/TenantAddressesSettings";

export const metadata = buildSeoMetadata({
  title: "Addresses",
  description: "Review and manage addresses in the Settings workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantAddressesSettings />;
}

