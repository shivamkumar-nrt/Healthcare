import { buildSeoMetadata } from "@/lib/seo";
import { TenantCreateTicketPage } from "@/components/tenant/features/support/TenantCreateTicketPage";

export const metadata = buildSeoMetadata({
  title: "Create Ticket",
  description: "Review and manage create ticket in the Communications workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TenantCreateTicketPage />;
}

