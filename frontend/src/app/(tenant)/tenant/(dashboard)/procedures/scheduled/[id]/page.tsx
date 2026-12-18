import { buildSeoMetadata } from "@/lib/seo";
import { ScheduledProceduresPage } from "@/components/tenant/features/procedures/ScheduledProceduresPage";

export const metadata = buildSeoMetadata({
  title: "Scheduled Procedure",
  description:
    "Review a scheduled procedure in the Procedures workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ScheduledProceduresPage initialScreen={{ kind: "case", id }} />;
}
