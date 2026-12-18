import { LiveChatPage } from "@/components/admin/pages/support/LiveChatPage";
import { buildSeoMetadata } from "@/lib/seo";

export const metadata = buildSeoMetadata({
  title: "Live Chat",
  description: "Manage tenant live chat conversations in the admin console.",
  isProtected: true,
});

export default function Page() {
  return <LiveChatPage />;
}
