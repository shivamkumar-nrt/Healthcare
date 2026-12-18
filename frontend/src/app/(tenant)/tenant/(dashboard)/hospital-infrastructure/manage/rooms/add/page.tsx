import { buildSeoMetadata } from "@/lib/seo";
import { RoomsListPage } from "@/components/tenant/features/procedures/RoomsListPage";

export const metadata = buildSeoMetadata({
  title: "Create Room",
  description: "Review and manage create room in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <RoomsListPage initialModalRoute="/hospital-infrastructure/manage/rooms/add" />;
}
