import { buildSeoMetadata } from "@/lib/seo";
import { RoomSchedulePage } from "@/components/tenant/features/procedures/RoomSchedulePage";

export const metadata = buildSeoMetadata({
  title: "Room Schedule",
  description: "Review and manage room schedule in the Procedure Master workspace of Klinivate EMR.",
  isProtected: true,
});

export default function Page() {
  return <RoomSchedulePage />;
}

