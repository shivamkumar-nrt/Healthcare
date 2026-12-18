import { buildSeoMetadata } from "@/lib/seo";
import { KnowledgeBasePage } from "@/components/admin/pages/support/KnowledgeBasePage";

export const metadata = buildSeoMetadata({
  title: "Knowledge Base",
  description: "Manage knowledge base in the Support area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <KnowledgeBasePage />;
}

