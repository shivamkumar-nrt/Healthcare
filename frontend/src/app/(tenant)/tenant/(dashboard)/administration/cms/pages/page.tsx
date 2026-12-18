import { buildSeoMetadata } from "@/lib/seo";
import { TenantCMSPagesPage } from "@/components/tenant/features/cms/TenantCMSPagesPage";

export const metadata = buildSeoMetadata({
  title: "Pages",
  description: "Review and manage pages in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantCMSPagesPage />;
}

