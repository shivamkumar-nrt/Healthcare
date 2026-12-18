import { buildSeoMetadata } from "@/lib/seo";
import { ScheduledProceduresPage } from "@/components/tenant/features/procedures/ScheduledProceduresPage";

export const metadata = buildSeoMetadata({
  title: "Procedure Calendar",
  description:
    "Review and manage the procedure calendar in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ScheduledProceduresPage view="calendar" />;
}
