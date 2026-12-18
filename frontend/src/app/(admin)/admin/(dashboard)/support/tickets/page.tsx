import { buildSeoMetadata } from "@/lib/seo";
import { TicketsPage } from "@/components/admin/pages/support/TicketsPage";

export const metadata = buildSeoMetadata({
  title: "Tickets",
  description: "Manage tickets in the Support area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <TicketsPage />;
}

