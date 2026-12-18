import { buildSeoMetadata } from "@/lib/seo";
import { CreateCMSPage } from "@/components/admin/pages/cms/CreateCMSPage";

export const metadata = buildSeoMetadata({
  title: "Create Page",
  description: "Manage create page in the CMS area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreateCMSPage />;
}

