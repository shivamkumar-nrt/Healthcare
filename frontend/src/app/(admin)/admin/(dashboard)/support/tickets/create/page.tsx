import { buildSeoMetadata } from "@/lib/seo";
import { CreateTicket } from "@/components/admin/pages/support/CreateTicket";

export const metadata = buildSeoMetadata({
  title: "Create Ticket",
  description: "Manage create ticket in the Support area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreateTicket />;
}

