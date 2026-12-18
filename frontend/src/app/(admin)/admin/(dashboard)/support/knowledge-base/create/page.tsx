import { buildSeoMetadata } from "@/lib/seo";
import { CreateArticle } from "@/components/admin/pages/support/CreateArticle";

export const metadata = buildSeoMetadata({
  title: "Create Knowledge Base",
  description: "Manage create knowledge base in the Support area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreateArticle />;
}

