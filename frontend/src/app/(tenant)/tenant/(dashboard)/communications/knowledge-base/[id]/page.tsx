import { buildSeoMetadata } from "@/lib/seo";
import { TenantViewArticlePage } from "@/components/tenant/features/support/TenantViewArticlePage";

export const metadata = buildSeoMetadata({
  title: "Knowledge Base Details",
  description: "Review and manage knowledge base details in the Communications workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TenantViewArticlePage />;
}

