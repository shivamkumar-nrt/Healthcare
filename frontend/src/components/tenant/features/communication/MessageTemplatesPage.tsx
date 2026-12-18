"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Clock, MessageSquare, Pencil, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { communicationService } from "@/services/communication.service";
import {
  CATEGORY_LABELS,
  CHANNEL_LABELS,
  formatUpdatedAt,
  TEMPLATE_CATEGORIES,
  TEMPLATE_CHANNELS,
  type CommunicationEventSummary,
  type TemplateChannel,
} from "./communication.helpers";
import { CHANNEL_ICONS } from "./components/channel-icons";
import { TemplateEditorSheet } from "./components/TemplateEditorSheet";

/**
 * Communication → Templates: every patient message the clinic sends, one row
 * per event, with its WhatsApp / SMS / Email switch and an editor for the
 * wording on each channel.
 */
export function MessageTemplatesPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canEdit = can("communication.templates", "update");

  const [events, setEvents] = useState<CommunicationEventSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEvents(await communicationService.listTemplates());
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load message templates",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Stable, so the editor does not reload (and jump back to its first tab)
  // every time this list re-renders after a save.
  const closeEditor = useCallback(() => setEditingEventId(null), []);
  const refreshAfterSave = useCallback(() => void load(), [load]);

  // The catalogue is a fixed list of ~20 messages returned whole, so narrowing
  // it for the eye is done here rather than as a server query.
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return events.filter(
      (event) =>
        (category === "all" || event.category === category) &&
        (!term ||
          event.label.toLowerCase().includes(term) ||
          event.description.toLowerCase().includes(term)),
    );
  }, [category, events, search]);

  const channelActive = useMemo(() => {
    const active: Partial<Record<TemplateChannel, boolean>> = {};
    for (const event of events) {
      for (const state of event.channels) {
        active[state.channel] = active[state.channel] || state.channelActive;
      }
    }
    return active;
  }, [events]);

  const toggleChannel = async (
    event: CommunicationEventSummary,
    channel: TemplateChannel,
    enabled: boolean,
  ) => {
    const key = `${event.eventId}:${channel}`;
    setSavingKey(key);
    try {
      const updated = await communicationService.setEventChannel(
        event.eventId,
        channel,
        enabled,
      );
      setEvents((current) =>
        current.map((row) => (row.eventId === updated.eventId ? updated : row)),
      );
      toast.success(
        `${event.label} ${enabled ? "will be sent" : "will not be sent"} on ${CHANNEL_LABELS[channel]}`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not update the channel",
      );
    } finally {
      setSavingKey(null);
    }
  };

  const hasFilters = Boolean(search) || category !== "all";

  const filterPanel = (
    <Card className="p-4">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="relative md:col-span-2">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search messages..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-9 text-sm">
              <SelectValue placeholder="Category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {TEMPLATE_CATEGORIES.map((item) => (
                <SelectItem key={item} value={item}>
                  {CATEGORY_LABELS[item]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0"
            onClick={() => {
              setSearch("");
              setCategory("all");
            }}
            disabled={!hasFilters}
            title="Reset filters"
            aria-label="Reset filters"
          >
            <RotateCcw className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </Card>
  );

  const renderChannelCell = (
    event: CommunicationEventSummary,
    channel: TemplateChannel,
  ) => {
    const state = event.channels.find((item) => item.channel === channel);
    if (!state) {
      return (
        <span className="text-xs text-gray-300 dark:text-zinc-700">—</span>
      );
    }
    const key = `${event.eventId}:${channel}`;
    return (
      <div className="flex flex-col items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <span>
              <Switch
                showStateLabel={false}
                checked={state.enabled}
                disabled={!canEdit || savingKey === key}
                onCheckedChange={(checked) =>
                  void toggleChannel(event, channel, checked)
                }
                aria-label={`${event.label} on ${CHANNEL_LABELS[channel]}`}
              />
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {!state.channelActive
              ? `${CHANNEL_LABELS[channel]} is switched off for the clinic — turn it on in Channel Settings`
              : state.enabled
                ? `Sent on ${CHANNEL_LABELS[channel]}`
                : `Not sent on ${CHANNEL_LABELS[channel]}`}
          </TooltipContent>
        </Tooltip>
        {state.customized && (
          <span
            className="text-[0.625rem] text-primary"
            style={{ fontWeight: 500 }}
          >
            Custom
          </span>
        )}
      </div>
    );
  };

  const grouped = TEMPLATE_CATEGORIES.map((item) => ({
    category: item,
    rows: visible.filter((event) => event.category === item),
  })).filter((group) => group.rows.length > 0);

  return (
    <>
      <PageHeader
        title="Message Templates"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={loading}
        reloadTooltip="Refresh"
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* Channel status */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
          {TEMPLATE_CHANNELS.map((channel) => {
            const Icon = CHANNEL_ICONS[channel];
            const active = Boolean(channelActive[channel]);
            return (
              <Card
                key={channel}
                className="p-4 bg-white dark:bg-black border-gray-200 dark:border-zinc-800"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-gray-100 dark:bg-zinc-900">
                      <Icon className="w-5 h-5 text-gray-600 dark:text-zinc-400" />
                    </div>
                    <div>
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {CHANNEL_LABELS[channel]}
                      </p>
                      <p
                        className={`text-xs ${active ? "text-green-600 dark:text-green-400" : "text-gray-500 dark:text-zinc-500"}`}
                      >
                        {active ? "Active" : "Switched off"}
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-xs"
                    onClick={() => navigateTo("/messaging/notifications")}
                  >
                    Settings
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>

        <Card className="p-0 overflow-hidden bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
          <div
            className="hidden md:grid grid-cols-[1fr_88px_88px_88px_150px_90px] gap-2 px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950 text-xs text-gray-500 dark:text-zinc-400"
            style={{ fontWeight: 500 }}
          >
            <span>Message</span>
            {TEMPLATE_CHANNELS.map((channel) => (
              <span key={channel} className="text-center">
                {CHANNEL_LABELS[channel]}
              </span>
            ))}
            <span>Wording</span>
            <span />
          </div>

          {loading && events.length === 0 ? (
            <p className="p-8 text-center text-sm text-gray-500 dark:text-zinc-400">
              Loading message templates...
            </p>
          ) : grouped.length === 0 ? (
            <div className="text-center py-12">
              <MessageSquare className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">
                No messages match these filters
              </p>
            </div>
          ) : (
            grouped.map((group) => (
              <div key={group.category}>
                <div
                  className="px-4 py-2 bg-gray-50/60 dark:bg-zinc-950/60 border-b border-gray-100 dark:border-zinc-900 text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-500"
                  style={{ fontWeight: 600 }}
                >
                  {CATEGORY_LABELS[group.category]}
                </div>
                {group.rows.map((event) => (
                  <div
                    key={event.eventId}
                    className="grid grid-cols-1 md:grid-cols-[1fr_88px_88px_88px_150px_90px] gap-2 items-center px-4 py-3 border-b border-gray-100 dark:border-zinc-900 last:border-b-0 hover:bg-gray-50/50 dark:hover:bg-zinc-950/50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 500 }}
                        >
                          {event.label}
                        </span>
                        {event.scheduled && (
                          <Badge
                            variant="outline"
                            className="text-[0.625rem] gap-1"
                          >
                            <Clock className="w-3 h-3" /> Automatic
                          </Badge>
                        )}
                        {event.languages.length > 1 && (
                          <Badge variant="outline" className="text-[0.625rem]">
                            English · हिन्दी
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                        {event.description}
                      </p>
                    </div>
                    {TEMPLATE_CHANNELS.map((channel) => (
                      <div
                        key={channel}
                        className="flex md:justify-center items-center gap-2"
                      >
                        <span className="md:hidden text-xs text-gray-500 w-20">
                          {CHANNEL_LABELS[channel]}
                        </span>
                        {renderChannelCell(event, channel)}
                      </div>
                    ))}
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      {formatUpdatedAt(event.updatedAt)}
                    </span>
                    <div className="flex md:justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs gap-1.5"
                        onClick={() => setEditingEventId(event.eventId)}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        {canEdit ? "Edit" : "View"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            ))
          )}
        </Card>
      </div>

      <TemplateEditorSheet
        eventId={editingEventId}
        canEdit={canEdit}
        onClose={closeEditor}
        onSaved={refreshAfterSave}
      />
    </>
  );
}
