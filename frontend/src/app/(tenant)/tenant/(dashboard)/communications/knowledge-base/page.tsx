import { buildSeoMetadata } from "@/lib/seo";
import { TenantKnowledgeBasePage } from "@/components/tenant/features/support/TenantKnowledgeBasePage";

export const metadata = buildSeoMetadata({
  title: "Knowledge Base",
  description: "Review and manage knowledge base in the Communications workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TenantKnowledgeBasePage />;
}

