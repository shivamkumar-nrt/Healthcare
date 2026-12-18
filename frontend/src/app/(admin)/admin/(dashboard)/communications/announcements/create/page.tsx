import { buildSeoMetadata } from "@/lib/seo";
import { CreateAnnouncement } from "@/components/admin/pages/communications/CreateAnnouncement";

export const metadata = buildSeoMetadata({
  title: "Create Announcement",
  description: "Manage create announcement in the Communications area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <CreateAnnouncement />;
}

