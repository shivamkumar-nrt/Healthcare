import { buildSeoMetadata } from "@/lib/seo";
import { TenantCMSLandingPage } from "@/components/tenant/features/cms/TenantCMSLandingPage";

export const metadata = buildSeoMetadata({
  title: "Landing Page",
  description: "Review and manage landing page in the CMS workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantCMSLandingPage />;
}

