"use client";

import {
  MediaManager as SharedMediaManager,
} from "@/components/admin/ui/MediaManager";
import type { MediaFile } from "@/services/file-manager.service";

interface MediaManagerProps {
  open: boolean;
  onClose: () => void;
  onSelect: (file: MediaFile) => void;
  selectedFileUrl?: string;
  mode?: "single" | "multiple";
}

export function MediaManager(props: MediaManagerProps) {
  return <SharedMediaManager {...props} allowedType="image" uploadPurpose="cms" />;
}
