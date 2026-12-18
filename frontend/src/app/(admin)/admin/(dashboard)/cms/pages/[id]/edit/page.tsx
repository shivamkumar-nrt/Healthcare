import { buildSeoMetadata } from "@/lib/seo";
import { CreateCMSPage } from "@/components/admin/pages/cms/CreateCMSPage";

export const metadata = buildSeoMetadata({
  title: "Edit Page",
  description: "Manage edit page in the CMS area of the admin console.",
  isProtected: true,
});

interface EditCMSPageProps {
  params: Promise<{
    id: string;
  }>;
}

export default async function EditCMSPageRoute({ params }: EditCMSPageProps) {
  const { id } = await params;
  return <CreateCMSPage pageId={id} />;
}

