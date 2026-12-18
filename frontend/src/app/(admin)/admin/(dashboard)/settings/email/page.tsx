import { buildSeoMetadata } from "@/lib/seo";
import { EmailSmtpSettings } from "@/components/admin/pages/settings/EmailSmtpSettings";

export const metadata = buildSeoMetadata({
  title: "Email (SMTP)",
  description: "Manage the platform SMTP server in the Settings area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <EmailSmtpSettings />;
}
