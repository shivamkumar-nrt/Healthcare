import { buildSeoMetadata } from "@/lib/seo";
import { RoomsListPage } from "@/components/tenant/features/procedures/RoomsListPage";

export const metadata = buildSeoMetadata({
  title: "Rooms",
  description: "Review and manage rooms in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <RoomsListPage />;
}

