"use client";

import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";
import {
  buildLogListQuery,
  type CommunicationEventDetail,
  type CommunicationEventSummary,
  type CommunicationLogEntry,
  type CommunicationLogSummary,
  type LogListFilters,
  type TemplateChannel,
  type TemplateContent,
  type TemplateLanguage,
  type TemplatePreview,
  type TemplateTestResult,
  type toSaveTemplatePayload,
} from "@/components/tenant/features/communication/communication.helpers";

const BASE = "/communication";

const templatePath = (
  eventId: string,
  channel: TemplateChannel,
  language: TemplateLanguage,
) => `${BASE}/templates/${encodeURIComponent(eventId)}/${channel}/${language}`;

export const communicationService = {
  listTemplates(): Promise<CommunicationEventSummary[]> {
    return clientApi<CommunicationEventSummary[]>(`${BASE}/templates`, {
      cache: "no-store",
    });
  },

  getTemplate(eventId: string): Promise<CommunicationEventDetail> {
    return clientApi<CommunicationEventDetail>(
      `${BASE}/templates/${encodeURIComponent(eventId)}`,
      {
        cache: "no-store",
      },
    );
  },

  saveTemplate(
    eventId: string,
    channel: TemplateChannel,
    language: TemplateLanguage,
    payload: ReturnType<typeof toSaveTemplatePayload>,
  ): Promise<TemplateContent> {
    return clientApi<TemplateContent>(
      templatePath(eventId, channel, language),
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  resetTemplate(
    eventId: string,
    channel: TemplateChannel,
    language: TemplateLanguage,
  ): Promise<TemplateContent> {
    return clientApi<TemplateContent>(
      templatePath(eventId, channel, language),
      { method: "DELETE" },
    );
  },

  previewTemplate(
    eventId: string,
    channel: TemplateChannel,
    language: TemplateLanguage,
    payload: { subject: string; body: string },
  ): Promise<TemplatePreview> {
    return clientApi<TemplatePreview>(
      `${templatePath(eventId, channel, language)}/preview`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  sendTest(
    eventId: string,
    channel: TemplateChannel,
    language: TemplateLanguage,
    recipient: string,
  ): Promise<TemplateTestResult> {
    return clientApi<TemplateTestResult>(
      `${templatePath(eventId, channel, language)}/test`,
      {
        method: "POST",
        body: JSON.stringify({ recipient }),
      },
    );
  },

  setEventChannel(
    eventId: string,
    channel: TemplateChannel,
    enabled: boolean,
  ): Promise<CommunicationEventSummary> {
    return clientApi<CommunicationEventSummary>(
      `${BASE}/templates/${encodeURIComponent(eventId)}/channels/${channel}`,
      { method: "PATCH", body: JSON.stringify({ enabled }) },
    );
  },

  listLogs(
    filters: LogListFilters,
  ): Promise<PaginatedData<CommunicationLogEntry>> {
    return clientPaginatedApi<CommunicationLogEntry>(
      `${BASE}/logs${buildLogListQuery(filters)}`,
      {
        cache: "no-store",
      },
    );
  },

  logSummary(days = 7): Promise<CommunicationLogSummary> {
    return clientApi<CommunicationLogSummary>(
      `${BASE}/logs/summary?days=${days}`,
      { cache: "no-store" },
    );
  },
};
