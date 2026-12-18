import { buildSeoMetadata } from "@/lib/seo";
import { ViewAddressPage } from "@/components/tenant/features/settings/ViewAddressPage";

export const metadata = buildSeoMetadata({
  title: "Address Details",
  description: "Review and manage address details in the Settings workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ViewAddressPage />;
}

