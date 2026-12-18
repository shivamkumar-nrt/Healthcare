import { buildSeoMetadata } from "@/lib/seo";
import { CMSPagesPage } from "@/components/admin/pages/cms/CMSPagesPage";

export const metadata = buildSeoMetadata({
  title: "Pages",
  description: "Manage pages in the CMS area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CMSPagesPage />;
}

