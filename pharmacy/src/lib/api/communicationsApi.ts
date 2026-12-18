/**
 * Calls behind Communications. See `@/lib/communications` for which
 * permission each route takes.
 *
 * The branch is not passed: the active branch travels on `x-active-branch-id`
 * and the API's branch interceptor scopes the log and summary from it.
 */

import { apiDelete, apiGet, apiGetPaginated, apiPatch, apiPost, apiPut, toQueryString } from '../http';
import {
  buildMessageLogQuery,
  buildNotificationsQuery,
  templateRows,
  type ChannelStatus,
  type MessageLogFilters,
  type MessageLogRow,
  type MessageSummary,
  type MessageTemplateRow,
  type MessagingChannel,
  type NotificationReadFilter,
  type NotificationRow,
} from '../communications';

const C = '/pharmacy/communications';

export const communicationsApi = {
  log(channel: MessagingChannel, filters: MessageLogFilters, page: number, limit: number) {
    return apiGetPaginated<MessageLogRow>(`${C}/log${buildMessageLogQuery(channel, filters, page, limit)}`);
  },

  summary(dateFrom: string, dateTo: string) {
    return apiGet<MessageSummary>(`${C}/summary${toQueryString({ dateFrom, dateTo })}`);
  },

  channels() {
    return apiGet<ChannelStatus>(`${C}/channels`);
  },

  async templates(): Promise<MessageTemplateRow[]> {
    return templateRows(await apiGet<unknown>('/pharmacy/message-templates'));
  },

  saveTemplate(payload: {
    templateKey: string;
    language: string;
    title: string;
    body: string;
    isActive: boolean;
  }) {
    return apiPut<MessageTemplateRow>('/pharmacy/message-templates', payload);
  },

  /** POST settings/notifications/test - `{ channel, recipient? }`. */
  sendTest(channel: MessagingChannel, recipient: string) {
    const trimmed = recipient.trim();
    return apiPost<{ sent: boolean; channel: string }>('/settings/notifications/test', {
      channel,
      ...(trimmed ? { recipient: trimmed } : {}),
    });
  },
};

export const notificationsApi = {
  list(read: NotificationReadFilter, page: number, limit: number) {
    return apiGetPaginated<NotificationRow>(`/notifications${buildNotificationsQuery(read, page, limit)}`);
  },

  markRead(id: string) {
    return apiPatch<NotificationRow>(`/notifications/${encodeURIComponent(id)}/read`);
  },

  markAllRead() {
    return apiPatch<{ updatedCount: number }>('/notifications/read-all');
  },

  remove(id: string) {
    return apiDelete<{ deleted: boolean }>(`/notifications/${encodeURIComponent(id)}`);
  },
};
