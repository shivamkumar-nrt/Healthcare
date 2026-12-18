import { buildSeoMetadata } from "@/lib/seo";
import { EditAddressPage } from "@/components/tenant/features/settings/EditAddressPage";

export const metadata = buildSeoMetadata({
  title: "Edit Address",
  description: "Review and manage edit address in the Settings workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <EditAddressPage />;
}

