import { buildSeoMetadata } from "@/lib/seo";
import { ViewTicket } from "@/components/admin/pages/support/ViewTicket";

export const metadata = buildSeoMetadata({
  title: "Ticket Details",
  description: "Manage ticket details in the Support area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <ViewTicket />;
}

