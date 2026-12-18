"use client";

import { Calendar, Eye, Megaphone, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { AnnouncementItem } from "@/services/announcements.service";
import {
  resolveStatusTone,
  statusToneBadge,
  type StatusTone,
} from "@/lib/status-tone";

interface QuickViewAnnouncementProps {
  announcement: AnnouncementItem | null;
  open: boolean;
  onClose: () => void;
  onEdit: (announcementId: string) => void;
  canEdit?: boolean;
}

function toTitleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function toDateTimeLabel(value?: string): string {
  if (!value) {
    return "-";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "-";
  }
  return parsed.toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// An announcement's severity and its lifecycle both map cleanly onto tones,
// and `resolveStatusTone` already supplies the neutral fallback both of these
// spelled out twice each.
const TYPE_TONES: Record<string, StatusTone> = {
  info: "info",
  warning: "warning",
  critical: "danger",
};

const STATUS_TONES_BY_STATE: Record<string, StatusTone> = {
  draft: "neutral",
  scheduled: "info",
  active: "success",
  archived: "neutral",
};

function getTypeBadgeClass(type: string): string {
  return statusToneBadge(resolveStatusTone(type, TYPE_TONES));
}

function getStatusBadgeClass(status: string): string {
  return statusToneBadge(resolveStatusTone(status, STATUS_TONES_BY_STATE));
}

export function QuickViewAnnouncement({
  announcement,
  open,
  onClose,
  onEdit,
  canEdit = true,
}: QuickViewAnnouncementProps) {
  if (!announcement) return null;

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-screen">
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between">
            <SheetTitle>
              {announcement.title}
            </SheetTitle>
          </div>
          <SheetDescription className="sr-only">
            Quick view of announcement details
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto">
          <div className="p-6 space-y-6">
            <div className="flex flex-col items-center text-center pb-6 border-b border-gray-200 dark:border-zinc-800">
              <div className="w-16 h-16 rounded-xl bg-[var(--brand-primary)]/10 flex items-center justify-center mb-3">
                <Megaphone className="w-8 h-8 text-[var(--brand-primary)]" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                {announcement.title}
              </h3>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                Audience: {toTitleCase(announcement.audience)}
              </p>
              <div className="flex items-center gap-2">
                <Badge className={getTypeBadgeClass(announcement.type)}>
                  {toTitleCase(announcement.type)}
                </Badge>
                <Badge className={getStatusBadgeClass(announcement.status)}>
                  {toTitleCase(announcement.status)}
                </Badge>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Audience
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {toTitleCase(announcement.audience)}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Eye className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                    Views
                  </p>
                  <p className="text-sm font-medium text-black dark:text-white">
                    {announcement.viewsCount.toLocaleString()}
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-6 border-t border-gray-200 dark:border-zinc-800">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">
                Schedule
              </h4>

              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      Start Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {toDateTimeLabel(announcement.startAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-zinc-900 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Calendar className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mb-1">
                      End Date
                    </p>
                    <p className="text-sm font-medium text-black dark:text-white">
                      {toDateTimeLabel(announcement.endAt)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="pt-6 border-t border-gray-200 dark:border-zinc-800">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
                Message
              </h4>
              <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50/60 dark:bg-zinc-900/30 p-4">
                <div
                  className="prose prose-sm dark:prose-invert max-w-none"
                  dangerouslySetInnerHTML={{ __html: announcement.message }}
                />
              </div>
            </div>
          </div>
        </div>

        {canEdit && (
          <div className="p-6 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0 bg-white dark:bg-black">
            <Button
              className="w-full bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white"
              onClick={() => onEdit(announcement.id)}
            >
              Edit Announcement
            </Button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
