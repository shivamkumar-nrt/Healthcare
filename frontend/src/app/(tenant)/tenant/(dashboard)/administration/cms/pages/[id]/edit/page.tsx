import { buildSeoMetadata } from "@/lib/seo";
import { TenantCreateCMSPage } from "@/components/tenant/features/cms/TenantCreateCMSPage";

export const metadata = buildSeoMetadata({
  title: "Edit Page",
  description: "Review and manage edit page in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantCreateCMSPage />;
}

