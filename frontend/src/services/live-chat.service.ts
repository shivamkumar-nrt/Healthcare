"use client";

import { clientApi } from "@/lib/client-api";

export type LiveChatConversationType =
  | "platform_support"
  | "tenant_internal"
  | "tenant_staff"
  | "patient_clinic"
  | "tenant_group"
  | "patient_staff";
export type LiveChatSenderType = "admin" | "tenant" | "patient" | "system";
export type LiveChatDeliveryStatus = "delivered" | "read";

export interface LiveChatImageAttachment {
  type: "image";
  name: string;
  size: string;
  url: string;
}

export interface SendLiveChatImageAttachment {
  type: "image";
  name: string;
  size: string;
  dataUrl: string;
}

export interface LiveChatConversation {
  id: string;
  type: LiveChatConversationType;
  status: "open" | "closed";
  tenantId: string | null;
  tenantName: string | null;
  patientId: string | null;
  patientName: string | null;
  displayName: string;
  initials: string;
  /** Photo of whoever the viewer is talking to in a 1:1 chat; null otherwise. */
  avatarUrl: string | null;
  roleLabel: string;
  departmentLabel: string;
  lastMessage: string;
  lastMessageAt: string | null;
  unread: number;
  pinned: boolean;
  /** Whether the other side has live chat open right now. */
  isOnline: boolean;
  /** Members of a group: all clinic staff (internal team) or the group's. */
  memberCount: number | null;
  /** Who is in a staff group (tenant_group only). */
  memberUserIds: string[] | null;
  /** Whether the viewer may rename the group and change its members. */
  canManage: boolean;
}

export interface LiveChatMessage {
  id: string;
  conversationId: string;
  senderType: LiveChatSenderType;
  senderUserId: string | null;
  senderPatientId: string | null;
  senderName: string;
  senderInitials: string;
  senderAvatarUrl: string | null;
  body: string;
  deliveryStatus: LiveChatDeliveryStatus;
  attachment: LiveChatImageAttachment | null;
  createdAt: string;
}

export interface LiveChatConversationDetail {
  conversation: LiveChatConversation;
  messages: LiveChatMessage[];
}

export interface LiveChatReadState {
  conversationId: string;
  lastReadAt: string;
  readerType: LiveChatSenderType;
  readerUserId: string | null;
  readerPatientId: string | null;
}

export interface LiveChatTypingState {
  conversationId: string;
  isTyping: boolean;
  updatedAt: string | null;
}

export interface LiveChatStartTarget {
  id: string;
  displayName: string;
  initials: string;
  /** The staff member's or patient's photo; null without one. */
  avatarUrl?: string | null;
  roleLabel: string;
  departmentLabel: string;
  /** Whether this staff member has live chat open right now. */
  isOnline?: boolean;
  tenantId?: string | null;
  tenantName?: string | null;
}

export async function listTenantLiveChatConversations() {
  return clientApi<LiveChatConversation[]>("/live-chat/conversations");
}

/** Every colleague, A-Z, for the Contacts tab. */
export async function listTenantLiveChatStaff() {
  return clientApi<LiveChatStartTarget[]>("/live-chat/staff");
}

export async function createTenantLiveChatGroup(input: {
  name: string;
  memberUserIds: string[];
}) {
  return clientApi<LiveChatConversationDetail>("/live-chat/groups", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateTenantLiveChatGroup(
  conversationId: string,
  input: { name?: string; memberUserIds?: string[] },
) {
  return clientApi<LiveChatConversationDetail>(
    `/live-chat/groups/${conversationId}`,
    { method: "PATCH", body: JSON.stringify(input) },
  );
}

export async function leaveTenantLiveChatGroup(conversationId: string) {
  return clientApi<{ id: string; left: true }>(
    `/live-chat/groups/${conversationId}/leave`,
    { method: "POST" },
  );
}

export async function searchTenantLiveChatStaff(query: string) {
  return clientApi<LiveChatStartTarget[]>(
    `/live-chat/staff/search?q=${encodeURIComponent(query)}`,
  );
}

export async function searchTenantLiveChatPatients(query: string) {
  return clientApi<LiveChatStartTarget[]>(
    `/live-chat/patients/search?q=${encodeURIComponent(query)}`,
  );
}

export async function startTenantStaffLiveChat(userId: string) {
  return clientApi<LiveChatConversationDetail>(
    "/live-chat/staff/conversations",
    {
      method: "POST",
      body: JSON.stringify({ userId }),
    },
  );
}

export async function startTenantPatientLiveChat(patientId: string) {
  return clientApi<LiveChatConversationDetail>(
    "/live-chat/patients/conversations",
    {
      method: "POST",
      body: JSON.stringify({ patientId }),
    },
  );
}

export async function getTenantLiveChatConversation(conversationId: string) {
  return clientApi<LiveChatConversationDetail>(
    `/live-chat/conversations/${conversationId}`,
  );
}

export async function sendTenantLiveChatMessage(
  conversationId: string,
  body: string,
  attachment?: SendLiveChatImageAttachment,
) {
  return clientApi<LiveChatMessage>(
    `/live-chat/conversations/${conversationId}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ body, attachment }),
    },
  );
}

export async function markTenantLiveChatRead(conversationId: string) {
  return clientApi<LiveChatReadState>(
    `/live-chat/conversations/${conversationId}/read`,
    { method: "PATCH" },
  );
}

export async function getTenantLiveChatTyping(conversationId: string) {
  return clientApi<LiveChatTypingState>(
    `/live-chat/conversations/${conversationId}/typing`,
  );
}

export async function setTenantLiveChatTyping(
  conversationId: string,
  isTyping: boolean,
) {
  return clientApi<LiveChatTypingState>(
    `/live-chat/conversations/${conversationId}/typing`,
    {
      method: "PATCH",
      body: JSON.stringify({ isTyping }),
    },
  );
}

export async function listAdminLiveChatConversations() {
  return clientApi<LiveChatConversation[]>("/live-chat/admin/conversations");
}

export async function getAdminLiveChatConversation(conversationId: string) {
  return clientApi<LiveChatConversationDetail>(
    `/live-chat/admin/conversations/${conversationId}`,
  );
}

export async function sendAdminLiveChatMessage(
  conversationId: string,
  body: string,
  attachment?: SendLiveChatImageAttachment,
) {
  return clientApi<LiveChatMessage>(
    `/live-chat/admin/conversations/${conversationId}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ body, attachment }),
    },
  );
}

export async function markAdminLiveChatRead(conversationId: string) {
  return clientApi<LiveChatReadState>(
    `/live-chat/admin/conversations/${conversationId}/read`,
    { method: "PATCH" },
  );
}

export async function getAdminLiveChatTyping(conversationId: string) {
  return clientApi<LiveChatTypingState>(
    `/live-chat/admin/conversations/${conversationId}/typing`,
  );
}

export async function setAdminLiveChatTyping(
  conversationId: string,
  isTyping: boolean,
) {
  return clientApi<LiveChatTypingState>(
    `/live-chat/admin/conversations/${conversationId}/typing`,
    {
      method: "PATCH",
      body: JSON.stringify({ isTyping }),
    },
  );
}

export async function listPatientLiveChatConversations() {
  return clientApi<LiveChatConversation[]>(
    "/patient-portal/live-chat/conversations",
  );
}

/** The staff of the patient's clinics, to chat with one directly. */
export async function listPatientLiveChatContacts() {
  return clientApi<LiveChatStartTarget[]>("/patient-portal/live-chat/contacts");
}

export async function startPatientStaffLiveChat(userId: string) {
  return clientApi<LiveChatConversationDetail>(
    "/patient-portal/live-chat/staff/conversations",
    { method: "POST", body: JSON.stringify({ userId }) },
  );
}

export async function getPatientLiveChatConversation(conversationId: string) {
  return clientApi<LiveChatConversationDetail>(
    `/patient-portal/live-chat/conversations/${conversationId}`,
  );
}

export async function sendPatientLiveChatMessage(
  conversationId: string,
  body: string,
  attachment?: SendLiveChatImageAttachment,
) {
  return clientApi<LiveChatMessage>(
    `/patient-portal/live-chat/conversations/${conversationId}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ body, attachment }),
    },
  );
}

export async function markPatientLiveChatRead(conversationId: string) {
  return clientApi<LiveChatReadState>(
    `/patient-portal/live-chat/conversations/${conversationId}/read`,
    { method: "PATCH" },
  );
}

export async function getPatientLiveChatTyping(conversationId: string) {
  return clientApi<LiveChatTypingState>(
    `/patient-portal/live-chat/conversations/${conversationId}/typing`,
  );
}

export async function setPatientLiveChatTyping(
  conversationId: string,
  isTyping: boolean,
) {
  return clientApi<LiveChatTypingState>(
    `/patient-portal/live-chat/conversations/${conversationId}/typing`,
    {
      method: "PATCH",
      body: JSON.stringify({ isTyping }),
    },
  );
}

/**
 * `asPatient` makes the server read the patient's own cookie
 * (`auth_token__patient`). Without it a patient on a clinic subdomain or
 * localhost would never connect, and so would always show as offline.
 */
export function createLiveChatSocket(
  options: { asPatient?: boolean } = {},
): WebSocket {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const query = options.asPatient ? "?as=patient" : "";
  return new WebSocket(
    `${protocol}//${window.location.host}/ws/live-chat${query}`,
  );
}
