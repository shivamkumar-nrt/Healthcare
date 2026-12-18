import { buildSeoMetadata } from "@/lib/seo";
import { TenantViewTicketPage } from "@/components/tenant/features/support/TenantViewTicketPage";

export const metadata = buildSeoMetadata({
  title: "Ticket Details",
  description: "Review and manage ticket details in the Communications workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TenantViewTicketPage />;
}

