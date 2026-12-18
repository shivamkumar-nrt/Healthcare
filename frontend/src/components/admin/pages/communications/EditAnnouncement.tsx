"use client";

import { AnnouncementForm } from "./AnnouncementForm";

interface EditAnnouncementProps {
  announcementId: string;
}

export function EditAnnouncement({ announcementId }: EditAnnouncementProps) {
  return <AnnouncementForm announcementId={announcementId} />;
}
