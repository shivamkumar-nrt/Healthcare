import { buildSeoMetadata } from "@/lib/seo";
import { RoomsListPage } from "@/components/tenant/features/procedures/RoomsListPage";

export const metadata = buildSeoMetadata({
  title: "Room Schedule",
  description: "Review and manage room schedule in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RoomsListPage initialModalRoute={`/hospital-infrastructure/manage/rooms/${id}/schedule`} />;
}
