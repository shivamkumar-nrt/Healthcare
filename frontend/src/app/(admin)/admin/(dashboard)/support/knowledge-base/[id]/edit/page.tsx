import { buildSeoMetadata } from "@/lib/seo";
import { EditArticle } from "@/components/admin/pages/support/EditArticle";

export const metadata = buildSeoMetadata({
  title: "Edit Knowledge Base",
  description: "Manage edit knowledge base in the Support area of the admin console.",
  isProtected: true,
});

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function Page({ params }: PageProps) {
  const { id } = await params;
  return <EditArticle articleId={id} />;
}


