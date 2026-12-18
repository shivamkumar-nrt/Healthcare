"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
} from "@/components/ui/sheet-styles";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { communicationService } from "@/services/communication.service";
import {
  channelTabLabel,
  LANGUAGE_LABELS,
  type CommunicationEventDetail,
  type TemplateChannel,
  type TemplateContent,
  type TemplateLanguage,
} from "../communication.helpers";
import { CHANNEL_ICONS } from "./channel-icons";
import { TemplateChannelForm } from "./TemplateChannelForm";

interface TemplateEditorSheetProps {
  eventId: string | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => void;
}

/**
 * The editor for one message: a tab per channel, the language switch for
 * messages written in more than one, and per tab the wording, variables,
 * provider fields, a live preview and a test send.
 */
export function TemplateEditorSheet({
  eventId,
  canEdit,
  onClose,
  onSaved,
}: TemplateEditorSheetProps) {
  // Kept with the event it belongs to, so a sheet reopened on another message
  // never shows the previous one's wording while the new one loads.
  const [loaded, setLoaded] = useState<CommunicationEventDetail | null>(null);
  const detail = loaded && loaded.eventId === eventId ? loaded : null;
  const loading = Boolean(eventId) && !detail;
  const [language, setLanguage] = useState<TemplateLanguage>("en");
  const [channel, setChannel] = useState<TemplateChannel>("whatsapp");

  useEffect(() => {
    if (!eventId) return;
    let cancelled = false;
    communicationService
      .getTemplate(eventId)
      .then((data) => {
        if (cancelled) return;
        setLanguage(data.languages[0] ?? "en");
        setChannel(data.templates[0]?.channel ?? "whatsapp");
        setLoaded(data);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load the template",
        );
        onClose();
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, onClose]);

  const channels = useMemo(
    () => [
      ...new Set((detail?.templates ?? []).map((template) => template.channel)),
    ],
    [detail],
  );

  const replaceTemplate = (updated: TemplateContent) => {
    setLoaded((current) =>
      current
        ? {
            ...current,
            templates: current.templates.map((template) =>
              template.channel === updated.channel &&
              template.language === updated.language
                ? updated
                : template,
            ),
          }
        : current,
    );
    onSaved();
  };

  return (
    <Sheet open={Boolean(eventId)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full sm:max-w-4xl bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-full overflow-hidden">
        <SheetHeader variant="brand">
          <div className="flex items-start justify-between gap-3">
            <div>
              <SheetTitle>
                {detail?.label ?? "Message template"}
              </SheetTitle>
              <SheetDescription className="mt-1">
                {detail?.description ?? ""}
              </SheetDescription>
            </div>
            {detail && detail.languages.length > 1 && (
              <Select
                value={language}
                onValueChange={(value) =>
                  setLanguage(value as TemplateLanguage)
                }
              >
                <SelectTrigger
                  className="h-8 w-44 border-transparent bg-white text-xs text-gray-900"
                  aria-label="Language"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {detail.languages.map((item) => (
                    <SelectItem key={item} value={item}>
                      {LANGUAGE_LABELS[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          {detail?.scheduled && (
            <Badge variant="outline" className={`w-fit text-[0.625rem] mt-2 text-gray-700 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}>
              Sent automatically by the reminder scheduler
            </Badge>
          )}
        </SheetHeader>

        <div className="flex-1 overflow-y-auto p-4">
          {loading || !detail ? (
            <p className="text-sm text-gray-500 dark:text-zinc-400 text-center py-10">
              Loading template...
            </p>
          ) : (
            <Tabs
              value={channel}
              onValueChange={(value) => setChannel(value as TemplateChannel)}
            >
              <TabsList>
                {channels.map((item) => {
                  const Icon = CHANNEL_ICONS[item];
                  const custom = detail.templates.some(
                    (template) =>
                      template.channel === item && template.isActive,
                  );
                  return (
                    <TabsTrigger
                      key={item}
                      value={item}
                      className="gap-1.5 text-xs"
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {channelTabLabel(item, detail.singleMessage)}
                      {custom && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-primary"
                          aria-label="Custom wording"
                        />
                      )}
                    </TabsTrigger>
                  );
                })}
              </TabsList>
              {channels.map((item) => {
                const content = detail.templates.find(
                  (template) =>
                    template.channel === item && template.language === language,
                );
                return (
                  <TabsContent key={item} value={item} className="mt-4">
                    {content ? (
                      <TemplateChannelForm
                        key={`${detail.eventId}:${item}:${language}`}
                        eventId={detail.eventId}
                        content={content}
                        variables={detail.variables}
                        singleMessage={detail.singleMessage}
                        canEdit={canEdit}
                        onSaved={replaceTemplate}
                      />
                    ) : (
                      <p className="text-sm text-gray-500">
                        This message has no wording on this channel.
                      </p>
                    )}
                  </TabsContent>
                );
              })}
            </Tabs>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
