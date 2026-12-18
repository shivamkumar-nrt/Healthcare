import { buildSeoMetadata } from "@/lib/seo";
import { ScheduledProceduresPage } from "@/components/tenant/features/procedures/ScheduledProceduresPage";

export const metadata = buildSeoMetadata({
  title: "Schedule Procedure",
  description:
    "Book a procedure in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <ScheduledProceduresPage initialScreen={{ kind: "book" }} />;
}
