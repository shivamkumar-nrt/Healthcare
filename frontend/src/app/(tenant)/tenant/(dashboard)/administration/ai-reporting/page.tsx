import { buildSeoMetadata } from "@/lib/seo";
import { TenantAiReportingSettings } from "@/components/tenant/features/settings/TenantAiReportingSettings";

export const metadata = buildSeoMetadata({
  title: "AI Reporting",
  description:
    "Review and manage AI reporting access in the Administration workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <TenantAiReportingSettings />;
}
