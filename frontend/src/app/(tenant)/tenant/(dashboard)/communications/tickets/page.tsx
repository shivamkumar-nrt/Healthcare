import { buildSeoMetadata } from "@/lib/seo";
import { TenantTicketsPage } from "@/components/tenant/features/support/TenantTicketsPage";

export const metadata = buildSeoMetadata({
  title: "Tickets",
  description: "Review and manage tickets in the Communications workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <TenantTicketsPage />;
}

