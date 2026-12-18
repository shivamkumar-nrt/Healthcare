import { buildSeoMetadata } from "@/lib/seo";
import { AddAddressPage } from "@/components/tenant/features/settings/AddAddressPage";

export const metadata = buildSeoMetadata({
  title: "Create Address",
  description: "Review and manage create address in the Settings workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <AddAddressPage />;
}

