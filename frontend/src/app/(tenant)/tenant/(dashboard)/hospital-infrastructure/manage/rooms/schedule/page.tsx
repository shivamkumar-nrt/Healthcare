import { buildSeoMetadata } from "@/lib/seo";
import { RoomsListPage } from "@/components/tenant/features/procedures/RoomsListPage";

export const metadata = buildSeoMetadata({
  title: "Schedule",
  description: "Review and manage schedule in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <RoomsListPage initialModalRoute="/hospital-infrastructure/manage/rooms/schedule" />;
}
