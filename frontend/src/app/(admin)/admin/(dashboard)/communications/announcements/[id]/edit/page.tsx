import { buildSeoMetadata } from "@/lib/seo";
import { EditAnnouncement } from "@/components/admin/pages/communications/EditAnnouncement";

export const metadata = buildSeoMetadata({
  title: "Edit Announcement",
  description: "Manage edit announcement in the Communications area of the admin console.",
  isProtected: true,
});

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function Page({ params }: PageProps) {
  const { id } = await params;
  return <EditAnnouncement announcementId={id} />;
}

