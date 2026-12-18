import { buildSeoMetadata } from "@/lib/seo";
import { CreateEmailTemplate } from "@/components/admin/pages/communications/CreateEmailTemplate";

export const metadata = buildSeoMetadata({
  title: "Create Email Template",
  description: "Manage create email template in the Communications area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreateEmailTemplate />;
}

