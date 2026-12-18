import { buildSeoMetadata } from "@/lib/seo";
import { AuditLogPage } from "@/components/tenant/features/audit/AuditLogPage";

export const metadata = buildSeoMetadata({
  title: "Activity",
  description: "Review and manage activity in the Reports workspace of Klinivate EMR.",
  isProtected: true,
});

export default function RoutePage() {
  return <AuditLogPage />;
}


