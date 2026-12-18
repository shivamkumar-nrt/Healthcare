import { buildSeoMetadata } from "@/lib/seo";
import { TenantCMSLandingPage } from "@/components/tenant/features/cms/TenantCMSLandingPage";

export const metadata = buildSeoMetadata({
  title: "CMS",
  description: "Review and manage cms in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantCMSLandingPage />;
}

