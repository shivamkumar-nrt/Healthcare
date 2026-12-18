import { buildSeoMetadata } from "@/lib/seo";
import { AnnouncementsPage } from "@/components/admin/pages/communications/AnnouncementsPage";

export const metadata = buildSeoMetadata({
  title: "Announcements",
  description: "Manage announcements in the Communications area of the admin console.",
  isProtected: true,
});

export default function Page() {
  return <AnnouncementsPage />;
}

