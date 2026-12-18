import { buildSeoMetadata } from "@/lib/seo";
import { ScheduledProceduresPage } from "@/components/tenant/features/procedures/ScheduledProceduresPage";

export const metadata = buildSeoMetadata({
  title: "Scheduled Procedures List",
  description:
    "Review scheduled procedures in list view in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ScheduledProceduresPage view="list" />;
}
