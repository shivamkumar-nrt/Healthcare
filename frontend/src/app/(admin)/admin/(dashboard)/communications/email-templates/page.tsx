import { buildSeoMetadata } from "@/lib/seo";
import { EmailTemplatesPage } from "@/components/admin/pages/communications/EmailTemplatesPage";

export const metadata = buildSeoMetadata({
  title: "Email Templates",
  description: "Manage email templates in the Communications area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <EmailTemplatesPage />;
}

