import { buildSeoMetadata } from "@/lib/seo";
import { ViewArticle } from "@/components/admin/pages/support/ViewArticle";

export const metadata = buildSeoMetadata({
  title: "Knowledge Base Details",
  description: "Manage knowledge base details in the Support area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <ViewArticle />;
}

