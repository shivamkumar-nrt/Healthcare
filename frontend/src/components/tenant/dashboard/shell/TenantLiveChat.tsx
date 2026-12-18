"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  X,
  Send,
  ArrowLeft,
  Image as ImageIcon,
  FileText,
  Download,
  Check,
  CheckCheck,
  Bot,
  Search,
  Clock,
  MessageCircle,
  Pin,
  Users,
  UserPlus,
  LogOut,
  Pencil,
  Contact as ContactIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { requestedChatStep, withLatestContact } from "@/lib/live-chat-open";
import {
  createLiveChatSocket,
  getAdminLiveChatConversation,
  getAdminLiveChatTyping,
  getTenantLiveChatConversation,
  getTenantLiveChatTyping,
  listAdminLiveChatConversations,
  listTenantLiveChatConversations,
  listTenantLiveChatStaff,
  leaveTenantLiveChatGroup,
  markAdminLiveChatRead,
  markTenantLiveChatRead,
  sendAdminLiveChatMessage,
  sendTenantLiveChatMessage,
  searchTenantLiveChatPatients,
  setAdminLiveChatTyping,
  setTenantLiveChatTyping,
  startTenantPatientLiveChat,
  startTenantStaffLiveChat,
  type LiveChatConversation,
  type LiveChatConversationDetail,
  type LiveChatConversationType,
  type LiveChatMessage as ApiLiveChatMessage,
  type LiveChatReadState,
  type LiveChatSenderType,
  type LiveChatStartTarget,
} from "@/services/live-chat.service";
import {
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
  SIDE_PANEL_BRAND_HEADER_CLASS,
  SIDE_PANEL_BRAND_TITLE_CLASS,
} from "@/components/ui/sheet-styles";
import { LiveChatGroupEditor } from "./LiveChatGroupEditor";
import { liveChatMessageSide } from "./live-chat-message-side";

/* ─────────────────── Types ─────────────────── */

interface ChatMessage {
  id: string;
  /** "user" is the signed-in person only; a colleague is "agent". */
  sender: "user" | "agent" | "system";
  /** Which party wrote it, so a patient chat can put the clinic on one side. */
  senderType?: LiveChatSenderType;
  agentName?: string;
  agentAvatar?: string;
  /** The sender's photo; their initials show without one. */
  agentAvatarUrl?: string | null;
  text: string;
  timestamp: string;
  status?: "sent" | "delivered" | "read";
  attachment?: {
    name: string;
    size: string;
    type: "image" | "document";
    url?: string;
  };
}

interface Contact {
  id: string;
  type: LiveChatConversationType;
  name: string;
  initials: string;
  /** Photo of the person on the other end; initials show without one. */
  avatarUrl?: string | null;
  role: string;
  department: string;
  status: "online" | "away" | "offline";
  lastMessage: string;
  /** Null until the first message: a chat nobody has written in has no time. */
  lastMessageTime: string | null;
  unread: number;
  pinned?: boolean;
  isGroup?: boolean;
  groupMembers?: number;
  /** Staff in a custom group (tenant_group only). */
  memberUserIds?: string[];
  /** Whether the viewer may rename the group and change its members. */
  canManage?: boolean;
}

/** WhatsApp-style tabs on the clinic's chat list. */
type ChatTab = "chats" | "groups" | "contacts";

type GroupEditorState =
  | { mode: "create" }
  | { mode: "edit"; contact: Contact };

type StartTarget = LiveChatStartTarget & {
  kind: "staff" | "patient";
};

type PendingImageAttachment = {
  name: string;
  size: string;
  url: string;
  dataUrl: string;
};

interface Props {
  isOpen: boolean;
  onClose: () => void;
  mode?: "tenant" | "admin";
  /** Open this conversation once it is in the list (from a bell notice). */
  openConversationId?: string | null;
  onConversationOpened?: () => void;
}

const LIVE_CHAT_LIST_POLL_INTERVAL_MS = 10000;

/** What the desk most often types, by who is on the other side. */
function quickRepliesFor(
  type: LiveChatConversationType,
  mode: "tenant" | "admin",
): string[] {
  if (mode === "admin") {
    return [
      "Thanks for reaching out — looking into it now.",
      "Could you share a screenshot of the issue?",
      "This is fixed now. Please refresh and check.",
      "Thank you!",
    ];
  }
  if (type === "patient_clinic" || type === "patient_staff") {
    return [
      "Thank you!",
      "Please share your reports here.",
      "Your appointment is confirmed.",
      "The doctor will get back to you shortly.",
    ];
  }
  if (type === "platform_support") {
    return [
      "Can you help me with billing?",
      "I need to report a bug",
      "How do I add a new user?",
      "Thank you!",
    ];
  }
  return ["On it.", "Done.", "Please check.", "Thank you!"];
}
const LIVE_CHAT_ACTIVE_POLL_INTERVAL_MS = 3000;
const LIVE_CHAT_ACTIVE_KEY = "klinivate.liveChat.activeConversation";
/** The server writes chat images to disk from base64; keep them phone-photo sized. */
const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024;

const LIVE_CHAT_TYPING_STOP_DELAY_MS = 1500;

/* ─────────────────── Helpers ─────────────────── */

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatRelativeTime(iso: string) {
  const now = new Date();
  const d = new Date(iso);
  const diffMs = now.getTime() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "now";
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function formatDateDivider(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return "Today";
  const y = new Date(today);
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatFileSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.readAsDataURL(file);
  });
}

const statusColorMap = {
  online: "#22c55e",
  away: "#f59e0b",
  offline: "#9ca3af",
};

/** Newest message first; a chat with no message yet goes last. */
function byLatestMessage(
  a: Pick<Contact, "lastMessageTime">,
  b: Pick<Contact, "lastMessageTime">,
): number {
  const time = (value: string | null) => (value ? Date.parse(value) || 0 : -1);
  return time(b.lastMessageTime) - time(a.lastMessageTime);
}

function mapConversation(conversation: LiveChatConversation): Contact {
  return {
    id: conversation.id,
    type: conversation.type,
    name: conversation.displayName,
    initials: conversation.initials,
    avatarUrl: conversation.avatarUrl,
    role: conversation.roleLabel,
    department: conversation.departmentLabel,
    // The server's: whether the other side has live chat open right now.
    status: conversation.isOnline ? "online" : "offline",
    lastMessage: conversation.lastMessage,
    lastMessageTime: conversation.lastMessageAt,
    unread: conversation.unread,
    pinned: conversation.pinned,
    isGroup:
      conversation.type === "platform_support" ||
      conversation.type === "tenant_internal" ||
      conversation.type === "tenant_group",
    groupMembers: conversation.memberCount ?? undefined,
    memberUserIds: conversation.memberUserIds ?? undefined,
    canManage: conversation.canManage ?? false,
  };
}

/**
 * Whether the signed-in person wrote this message. Not "anyone on my side": in
 * a staff or internal team chat everyone is clinic staff, and a colleague's
 * message belongs on the left with their name on it.
 */
function isOwnMessage(
  message: ApiLiveChatMessage,
  mode: "tenant" | "admin",
  viewerUserId: string | null,
): boolean {
  return (
    message.senderType === mode &&
    Boolean(viewerUserId) &&
    message.senderUserId === viewerUserId
  );
}

/**
 * Whether a read by `readState` should turn the viewer's ticks blue: the
 * patient in a patient chat, Klinivate Support in the support chat (the clinic
 * when the viewer is Support), any other staff member in a team chat.
 */
function isCounterpartRead(
  type: LiveChatConversationType | undefined,
  readState: Pick<LiveChatReadState, "readerType" | "readerUserId">,
  mode: "tenant" | "admin",
  viewerUserId: string | null,
): boolean {
  if (mode === "admin") return readState.readerType === "tenant";
  if (type === "patient_clinic") return readState.readerType === "patient";
  if (type === "patient_staff") return readState.readerType === "patient";
  if (type === "platform_support") return readState.readerType === "admin";
  return (
    readState.readerType === "tenant" &&
    readState.readerUserId !== viewerUserId
  );
}

function mapMessage(
  message: ApiLiveChatMessage,
  mode: "tenant" | "admin",
  viewerUserId: string | null,
): ChatMessage {
  return {
    id: message.id,
    sender: isOwnMessage(message, mode, viewerUserId) ? "user" : "agent",
    senderType: message.senderType,
    agentName: message.senderName,
    agentAvatar: message.senderInitials,
    agentAvatarUrl: message.senderAvatarUrl,
    text: message.body,
    timestamp: message.createdAt,
    status: message.deliveryStatus,
    attachment: message.attachment
      ? {
          name: message.attachment.name,
          size: message.attachment.size,
          type: "image",
          url: message.attachment.url,
        }
      : undefined,
  };
}

/* ─────────────────── Component ─────────────────── */

export function TenantLiveChat({
  isOpen,
  onClose,
  mode = "tenant",
  openConversationId = null,
  onConversationOpened,
}: Props) {
  const { user, can } = useAuth();
  // Admin mode runs on admin:live_chat permissions, checked by its own routes.
  const canWriteChat = mode === "admin" || can("live_chat", "update");
  const viewerUserId = user?.id ?? null;
  const [listReloadKey, setListReloadKey] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [liveContacts, setLiveContacts] = useState<Contact[]>([]);
  const [listLoaded, setListLoaded] = useState(false);
  const [selectedContact, setActiveContact] = useState<Contact | null>(null);
  // Follows the list, so the header's Online/Offline does not freeze at the click.
  const activeContact = withLatestContact(selectedContact, liveContacts);
  const [searchQuery, setSearchQuery] = useState("");
  const [messages, setMessages] = useState<Record<string, ChatMessage[]>>({});
  const [startTargets, setStartTargets] = useState<StartTarget[]>([]);
  const [inputValue, setInputValue] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [showQuickReplies, setShowQuickReplies] = useState(false);
  const [pendingImage, setPendingImage] =
    useState<PendingImageAttachment | null>(null);
  const [activeTab, setActiveTab] = useState<ChatTab>("chats");
  const [staffContacts, setStaffContacts] = useState<LiveChatStartTarget[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [groupEditor, setGroupEditor] = useState<GroupEditorState | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const liveContactsRef = useRef<Contact[]>([]);
  const socketRef = useRef<WebSocket | null>(null);
  const typingStopTimeoutRef = useRef<number | null>(null);

  /*
   * Scrolling follows the conversation, not every refresh. It used to run on
   * each poll (a new messages object and a new contact object every few
   * seconds), so anyone who scrolled up to read was pulled back to the bottom.
   * Now: opening a chat jumps to the latest message; a new message is followed
   * only when the reader is already at the bottom; sending always goes there.
   */
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const scrolledRef = useRef<{ id: string | null; count: number }>({
    id: null,
    count: 0,
  });
  const activeContactId = activeContact?.id ?? null;
  const activeMessageCount = activeContactId
    ? (messages[activeContactId]?.length ?? 0)
    : 0;

  const scrollToBottom = useCallback((smooth = true) => {
    const list = messagesScrollRef.current;
    if (!list) return;
    list.scrollTo({ top: list.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    isNearBottomRef.current = true;
  }, []);

  useEffect(() => {
    if (!isOpen || !activeContactId) {
      scrolledRef.current = { id: null, count: 0 };
      return;
    }
    const previous = scrolledRef.current;
    const opening = previous.id !== activeContactId;
    const grew = activeMessageCount > previous.count;
    scrolledRef.current = { id: activeContactId, count: activeMessageCount };
    if (opening) {
      scrollToBottom(false);
    } else if (grew && isNearBottomRef.current) {
      scrollToBottom();
    }
  }, [isOpen, activeContactId, activeMessageCount, scrollToBottom]);

  // Focus once per opened chat, not on every refresh of the contact.
  useEffect(() => {
    if (isOpen && activeContactId) {
      const timer = window.setTimeout(
        () => inputRef.current?.focus({ preventScroll: true }),
        200,
      );
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, activeContactId]);

  useEffect(() => {
    liveContactsRef.current = liveContacts;
  }, [liveContacts]);

  useEffect(() => {
    if (!isOpen) return;

    let isMounted = true;
    const listConversations =
      mode === "admin"
        ? listAdminLiveChatConversations
        : listTenantLiveChatConversations;

    const loadConversations = () => {
      listConversations()
        .then((items) => {
          if (!isMounted) return;
          setLiveContacts(items.map(mapConversation));
          setListLoaded(true);
        })
        .catch(() => {
          if (!isMounted) return;
          setLiveContacts([]);
          setListLoaded(true);
        });
    };

    loadConversations();
    const intervalId = window.setInterval(
      loadConversations,
      LIVE_CHAT_LIST_POLL_INTERVAL_MS,
    );

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, [isOpen, mode, listReloadKey]);

  const liveContactIds = liveContacts.map((contact) => contact.id).join("|");

  useEffect(() => {
    if (!isOpen || !liveContactIds) return;

    const socket = createLiveChatSocket();
    socketRef.current = socket;
    socket.addEventListener("open", () => {
      liveContactsRef.current.forEach((contact) => {
        socket.send(
          JSON.stringify({
            type: "subscribe",
            conversationId: contact.id,
          }),
        );
      });
    });
    socket.addEventListener("message", (event) => {
      let payload: {
        type?: string;
        conversationId?: string;
        message?: ApiLiveChatMessage;
        readState?: LiveChatReadState;
        userId?: string;
        isTyping?: boolean;
      };
      try {
        payload = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (!payload.conversationId) return;
      const conversationId = payload.conversationId;
      const contact = liveContactsRef.current.find(
        (item) => item.id === conversationId,
      );
      if (payload.type === "message.created" && payload.message) {
        const mappedMessage = mapMessage(payload.message, mode, viewerUserId);
        const isMine = mappedMessage.sender === "user";
        if (!contact) {
          // A chat this list has not seen yet: pick it up now, not at the poll.
          setListReloadKey((key) => key + 1);
          return;
        }
        if (activeContact?.id === conversationId && !isMine) {
          // Open on screen, so it is read the moment it lands.
          const markRead =
            mode === "admin" ? markAdminLiveChatRead : markTenantLiveChatRead;
          void markRead(conversationId).catch(() => undefined);
          setIsTyping(false);
        }
        if (activeContact?.id === payload.conversationId) {
          setMessages((prev) => ({
            ...prev,
            [payload.conversationId as string]: [
              ...(prev[payload.conversationId as string] || []).filter(
                (message) => message.id !== mappedMessage.id,
              ),
              mappedMessage,
            ],
          }));
        }
        setLiveContacts((prev) =>
          prev.map((contact) =>
            contact.id === payload.conversationId
              ? {
                  ...contact,
                  lastMessage: mappedMessage.text,
                  lastMessageTime: mappedMessage.timestamp,
                  unread:
                    activeContact?.id === payload.conversationId || isMine
                      ? contact.unread
                      : contact.unread + 1,
                }
              : contact,
          ),
        );
      }
      const readState = payload.readState;
      if (
        payload.type === "read.updated" &&
        readState &&
        isCounterpartRead(contact?.type, readState, mode, viewerUserId)
      ) {
        const readAt = new Date(readState.lastReadAt).getTime();
        setMessages((prev) => ({
          ...prev,
          [conversationId]: (prev[conversationId] || []).map((message) =>
            message.sender === "user" &&
            new Date(message.timestamp).getTime() <= readAt
              ? { ...message, status: "read" }
              : message,
          ),
        }));
      }
      if (
        payload.type === "typing.updated" &&
        payload.conversationId === activeContact?.id &&
        // Another tab of the same person is not the other side typing.
        payload.userId !== viewerUserId
      ) {
        setIsTyping(payload.isTyping === true);
      }
    });

    return () => {
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      socket.close();
    };
  }, [activeContact?.id, isOpen, liveContactIds, mode, viewerUserId]);

  // Contacts: every colleague, fetched when the tab or the group form needs it.
  const needsStaffContacts =
    isOpen &&
    mode === "tenant" &&
    (activeTab === "contacts" || groupEditor !== null);
  useEffect(() => {
    if (!needsStaffContacts) return;
    let isMounted = true;
    const timer = window.setTimeout(() => {
      setStaffLoading(true);
      listTenantLiveChatStaff()
        .then((items) => {
          if (isMounted) setStaffContacts(items);
        })
        .catch(() => {
          if (isMounted) toast.error("Could not load staff contacts.");
        })
        .finally(() => {
          if (isMounted) setStaffLoading(false);
        });
    }, 0);
    return () => {
      isMounted = false;
      window.clearTimeout(timer);
    };
  }, [needsStaffContacts]);

  // Staff are on the Contacts tab; searching on Chats finds patients to start.
  const canSearchStartTargets =
    isOpen &&
    mode === "tenant" &&
    canWriteChat &&
    activeTab === "chats" &&
    searchQuery.trim().length >= 2;

  useEffect(() => {
    if (!canSearchStartTargets) return;
    let isMounted = true;
    const timer = window.setTimeout(() => {
      searchTenantLiveChatPatients(searchQuery)
        .then((patients) => {
          if (!isMounted) return;
          setStartTargets(
            patients.map((item) => ({ ...item, kind: "patient" as const })),
          );
        })
        .catch(() => {
          if (!isMounted) return;
          setStartTargets([]);
        });
    }, 250);

    return () => {
      isMounted = false;
      window.clearTimeout(timer);
    };
  }, [canSearchStartTargets, searchQuery]);

  // filter contacts
  const filteredContacts = liveContacts.filter(
    (c) =>
      !searchQuery ||
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.role.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.department.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const pinnedContacts = filteredContacts.filter((c) => c.pinned);
  // Recent: whoever wrote last on top - also as messages arrive live - and
  // chats with no message yet at the bottom (27-10-2026).
  const otherContacts = filteredContacts
    .filter((c) => !c.pinned)
    .sort(byLatestMessage);
  const visibleStartTargets = canSearchStartTargets ? startTargets : [];
  const patientTargets = visibleStartTargets.filter(
    (target) => target.kind === "patient",
  );
  // Tabs (clinic side): 1:1 chats, groups (pinned team/support first), staff.
  const chatTabContacts = otherContacts.filter((c) => !c.isGroup);
  const groupTabContacts = otherContacts.filter((c) => c.isGroup);
  const filteredStaffContacts = staffContacts.filter(
    (person) =>
      !searchQuery ||
      [person.displayName, person.roleLabel, person.departmentLabel]
        .join(" ")
        .toLowerCase()
        .includes(searchQuery.toLowerCase()),
  );
  const unreadIn = (list: Contact[]) =>
    list.reduce((sum, contact) => sum + contact.unread, 0);
  const chatTabUnread = unreadIn(liveContacts.filter((c) => !c.isGroup));
  const groupTabUnread = unreadIn(liveContacts.filter((c) => c.isGroup));

  const totalUnread = liveContacts.reduce((s, c) => s + c.unread, 0);

  const refreshActiveConversation = useCallback(
    async (conversationId: string, options: { markAsRead?: boolean } = {}) => {
      const getConversation =
        mode === "admin"
          ? getAdminLiveChatConversation
          : getTenantLiveChatConversation;
      const markRead =
        mode === "admin" ? markAdminLiveChatRead : markTenantLiveChatRead;
      const detail = await getConversation(conversationId);
      const mappedConversation = mapConversation(detail.conversation);

      setMessages((prev) => ({
        ...prev,
        [conversationId]: detail.messages.map((message) =>
          mapMessage(message, mode, viewerUserId),
        ),
      }));
      setLiveContacts((prev) =>
        prev.map((item) =>
          item.id === conversationId
            ? {
                ...mappedConversation,
                unread: options.markAsRead ? 0 : mappedConversation.unread,
              }
            : item,
        ),
      );

      if (options.markAsRead && canWriteChat) {
        await markRead(conversationId);
      }
    },
    [canWriteChat, mode, viewerUserId],
  );

  const refreshTypingState = useCallback(
    async (conversationId: string) => {
      const getTyping =
        mode === "admin" ? getAdminLiveChatTyping : getTenantLiveChatTyping;
      const state = await getTyping(conversationId);
      setIsTyping(state.isTyping);
    },
    [mode],
  );

  // A bell notice asked for this conversation: open it once the list has it.
  // Handed back first, so a refresh of the list never re-opens it.
  useEffect(() => {
    if (!isOpen || !openConversationId) return;
    const step = requestedChatStep(openConversationId, liveContacts, listLoaded);
    if (step === "wait") return;
    const contact = liveContacts.find((item) => item.id === openConversationId);
    if (!contact) {
      // Not in the list: ask for it directly, and say so if it cannot be had.
      const getConversation =
        mode === "admin"
          ? getAdminLiveChatConversation
          : getTenantLiveChatConversation;
      let cancelled = false;
      getConversation(openConversationId)
        .then((detail) => {
          if (cancelled) return;
          const found = mapConversation(detail.conversation);
          setLiveContacts((prev) =>
            prev.some((item) => item.id === found.id) ? prev : [found, ...prev],
          );
        })
        .catch(() => {
          if (cancelled) return;
          onConversationOpened?.();
          toast.error("This chat is no longer available.");
        });
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setTimeout(() => {
      onConversationOpened?.();
      if (activeContactId === contact.id) return;
      setIsTyping(false);
      setShowQuickReplies(false);
      setActiveContact(contact);
      void refreshActiveConversation(contact.id, { markAsRead: true }).catch(
        () => toast.error("Could not open this chat. Please try again."),
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    activeContactId,
    isOpen,
    listLoaded,
    liveContacts,
    mode,
    onConversationOpened,
    openConversationId,
    refreshActiveConversation,
  ]);

  // After a page reload, back on the conversation that was on screen. Once only,
  // so closing a chat afterwards stays closed.
  const activeConversationRestored = useRef(false);
  useEffect(() => {
    if (
      !isOpen ||
      activeConversationRestored.current ||
      activeContactId ||
      openConversationId ||
      !liveContacts.length
    ) {
      return;
    }
    activeConversationRestored.current = true;
    const contact = liveContacts.find(
      (item) => item.id === sessionStorage.getItem(LIVE_CHAT_ACTIVE_KEY),
    );
    if (!contact) return;
    const timer = window.setTimeout(() => {
      setActiveContact(contact);
      void refreshActiveConversation(contact.id, { markAsRead: true }).catch(
        () => undefined,
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    activeContactId,
    isOpen,
    liveContacts,
    openConversationId,
    refreshActiveConversation,
  ]);

  useEffect(() => {
    if (activeContactId) {
      sessionStorage.setItem(LIVE_CHAT_ACTIVE_KEY, activeContactId);
    } else if (activeConversationRestored.current) {
      sessionStorage.removeItem(LIVE_CHAT_ACTIVE_KEY);
    }
  }, [activeContactId]);

  useEffect(() => {
    if (!isOpen || !activeContact?.id) return;

    const intervalId = window.setInterval(() => {
      void refreshActiveConversation(activeContact.id, {
        markAsRead: true,
      }).catch(() => undefined);
      void refreshTypingState(activeContact.id).catch(() => undefined);
    }, LIVE_CHAT_ACTIVE_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [
    activeContact?.id,
    isOpen,
    refreshActiveConversation,
    refreshTypingState,
  ]);

  const sendTypingState = useCallback(
    async (isTypingNow: boolean) => {
      if (!activeContactId) return;
      const payload = JSON.stringify({
        type: "typing",
        conversationId: activeContactId,
        isTyping: isTypingNow,
      });
      if (socketRef.current?.readyState === WebSocket.OPEN) {
        socketRef.current.send(payload);
      }
      const setTyping =
        mode === "admin" ? setAdminLiveChatTyping : setTenantLiveChatTyping;
      await setTyping(activeContactId, isTypingNow);
    },
    [activeContactId, mode],
  );

  const scheduleTypingStop = useCallback(() => {
    if (typingStopTimeoutRef.current) {
      window.clearTimeout(typingStopTimeoutRef.current);
    }
    typingStopTimeoutRef.current = window.setTimeout(() => {
      void sendTypingState(false).catch(() => undefined);
      typingStopTimeoutRef.current = null;
    }, LIVE_CHAT_TYPING_STOP_DELAY_MS);
  }, [sendTypingState]);

  useEffect(
    () => () => {
      if (typingStopTimeoutRef.current) {
        window.clearTimeout(typingStopTimeoutRef.current);
        typingStopTimeoutRef.current = null;
      }
      void sendTypingState(false).catch(() => undefined);
    },
    [activeContact?.id, sendTypingState],
  );

  const handleSend = async () => {
    const text = inputValue.trim();
    if ((!text && !pendingImage) || !activeContact || isSending) return;

    setIsSending(true);
    setInputValue("");
    setShowQuickReplies(false);
    if (typingStopTimeoutRef.current) {
      window.clearTimeout(typingStopTimeoutRef.current);
      typingStopTimeoutRef.current = null;
    }
    void sendTypingState(false).catch(() => undefined);
    const sendMessage =
      mode === "admin" ? sendAdminLiveChatMessage : sendTenantLiveChatMessage;
    let sent: ApiLiveChatMessage;
    try {
      sent = await sendMessage(
        activeContact.id,
        text || `Image: ${pendingImage?.name ?? "attachment"}`,
        pendingImage
          ? {
              type: "image",
              name: pendingImage.name,
              size: pendingImage.size,
              dataUrl: pendingImage.dataUrl,
            }
          : undefined,
      );
    } catch (error) {
      // Give the text back rather than lose what was typed.
      setInputValue(text);
      toast.error(
        error instanceof Error && error.message
          ? `Message not sent: ${error.message}`
          : "Message not sent. Please try again.",
      );
      setIsSending(false);
      return;
    }
    setIsSending(false);
    const sentMessage = mapMessage(sent, mode, viewerUserId);
    const mappedMessage = {
      ...sentMessage,
      text: text || sentMessage.text,
    };
    clearPendingImage();
    // Your own message always takes you to the bottom.
    isNearBottomRef.current = true;
    setMessages((prev) => ({
      ...prev,
      [activeContact.id]: [
        ...(prev[activeContact.id] || []).filter(
          (message) => message.id !== mappedMessage.id,
        ),
        mappedMessage,
      ],
    }));
    setLiveContacts((prev) =>
      prev.map((contact) =>
        contact.id === activeContact.id
          ? {
              ...contact,
              lastMessage: mappedMessage.text,
              lastMessageTime: mappedMessage.timestamp,
            }
          : contact,
      ),
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleInputChange = (value: string) => {
    setInputValue(value);
    if (!value.trim()) {
      if (typingStopTimeoutRef.current) {
        window.clearTimeout(typingStopTimeoutRef.current);
        typingStopTimeoutRef.current = null;
      }
      void sendTypingState(false).catch(() => undefined);
      return;
    }
    void sendTypingState(true).catch(() => undefined);
    scheduleTypingStop();
  };

  const handleQuickReply = (text: string) => {
    setInputValue(text);
    setShowQuickReplies(false);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleFileAttach = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Only images can be sent in chat.");
      return;
    }
    if (file.size > MAX_CHAT_IMAGE_BYTES) {
      toast.error("Image is too large. Please send one under 5 MB.");
      return;
    }
    const dataUrl = await readImageAsDataUrl(file);

    setPendingImage((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return {
        name: file.name,
        size: formatFileSize(file.size),
        url: URL.createObjectURL(file),
        dataUrl,
      };
    });
  };

  const clearPendingImage = () => {
    setPendingImage((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
  };

  const openContact = async (contact: Contact) => {
    setIsTyping(false);
    setShowQuickReplies(false);
    setActiveContact(contact);
    try {
      await refreshActiveConversation(contact.id, { markAsRead: true });
    } catch {
      toast.error("Could not open this chat. Please try again.");
      return;
    }
    await refreshTypingState(contact.id).catch(() => undefined);
  };

  const startTargetChat = async (target: StartTarget) => {
    let detail: Awaited<ReturnType<typeof startTenantStaffLiveChat>>;
    try {
      detail =
        target.kind === "staff"
          ? await startTenantStaffLiveChat(target.id)
          : await startTenantPatientLiveChat(target.id);
    } catch {
      toast.error(`Could not start a chat with ${target.displayName}.`);
      return;
    }
    const contact = mapConversation(detail.conversation);
    setLiveContacts((prev) => {
      const existing = prev.filter((item) => item.id !== contact.id);
      return [contact, ...existing];
    });
    setMessages((prev) => ({
      ...prev,
      [contact.id]: detail.messages.map((message) =>
        mapMessage(message, mode, viewerUserId),
      ),
    }));
    setIsTyping(false);
    setActiveContact(contact);
    setActiveTab(contact.isGroup ? "groups" : "chats");
    setSearchQuery("");
    setStartTargets([]);
    await markTenantLiveChatRead(contact.id).catch(() => undefined);
  };

  /** A group was created or edited: show it, open on its chat. */
  const handleGroupSaved = (detail: LiveChatConversationDetail) => {
    const contact = mapConversation(detail.conversation);
    setLiveContacts((prev) => [
      contact,
      ...prev.filter((item) => item.id !== contact.id),
    ]);
    setMessages((prev) => ({
      ...prev,
      [contact.id]: detail.messages.map((message) =>
        mapMessage(message, mode, viewerUserId),
      ),
    }));
    setGroupEditor(null);
    setActiveTab("groups");
    setSearchQuery("");
    setIsTyping(false);
    setActiveContact(contact);
  };

  const handleLeaveGroup = async (contact: Contact) => {
    const confirmed = await confirmAction({
      title: `Leave "${contact.name}"?`,
      description:
        "You will stop getting its messages. A member can add you back.",
      confirmLabel: "Leave group",
    });
    if (!confirmed) return;
    try {
      await leaveTenantLiveChatGroup(contact.id);
    } catch {
      toast.error("Could not leave the group. Please try again.");
      return;
    }
    setLiveContacts((prev) => prev.filter((item) => item.id !== contact.id));
    setActiveContact(null);
    setActiveTab("groups");
    toast.success(`You left ${contact.name}`);
  };

  const StatusIcon2 = ({ status }: { status?: string }) => {
    if (status === "read")
      return <CheckCheck className="w-3 h-3 text-[var(--brand-primary)]" />;
    if (status === "delivered")
      return (
        <CheckCheck className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
      );
    if (status === "sent")
      return <Check className="w-3 h-3 text-gray-400 dark:text-zinc-500" />;
    return null;
  };

  // group messages by date
  const currentMessages = activeContact ? messages[activeContact.id] || [] : [];
  const grouped: { date: string; msgs: ChatMessage[] }[] = [];
  currentMessages.forEach((msg) => {
    const d = formatDateDivider(msg.timestamp);
    const last = grouped[grouped.length - 1];
    if (last && last.date === d) last.msgs.push(msg);
    else grouped.push({ date: d, msgs: [msg] });
  });

  if (!isOpen) return null;

  /* ═══════════════════════════════════════════════ */
  /*                   RENDER                        */
  /* ═══════════════════════════════════════════════ */

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/20 dark:bg-black/40 z-40 cursor-pointer"
        onClick={onClose}
      />

      {/* Sidebar Panel */}
      <div
        className={`fixed top-0 right-0 h-full w-full md:w-[420px] bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 z-50 transform transition-transform duration-300 ease-in-out flex flex-col ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {groupEditor ? (
          /* ════════════════ NEW / EDIT GROUP ════════════════ */
          <LiveChatGroupEditor
            key={
              groupEditor.mode === "edit" ? groupEditor.contact.id : "new-group"
            }
            groupId={
              groupEditor.mode === "edit" ? groupEditor.contact.id : undefined
            }
            initialName={
              groupEditor.mode === "edit" ? groupEditor.contact.name : ""
            }
            initialMemberIds={
              groupEditor.mode === "edit"
                ? (groupEditor.contact.memberUserIds ?? [])
                : []
            }
            viewerUserId={viewerUserId}
            staff={staffContacts}
            staffLoading={staffLoading}
            onCancel={() => setGroupEditor(null)}
            onSaved={handleGroupSaved}
          />
        ) : !activeContact ? (
          /* ════════════════ CONTACT LIST VIEW ════════════════ */
          <>
            {/* Header */}
            <div className={SIDE_PANEL_BRAND_HEADER_CLASS}>
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                  <MessageCircle className="w-4 h-4" />
                </div>
                <div>
                  <h2 className={SIDE_PANEL_BRAND_TITLE_CLASS}>Live Chat</h2>
                  <p className="text-xs text-white/80">
                    {
                      liveContacts.filter(
                        (c) => !c.isGroup && c.status === "online",
                      ).length
                    }{" "}
                    online
                    {totalUnread > 0 && (
                      <>
                        {" "}
                        ·{" "}
                        <span className="text-white" style={{ fontWeight: 600 }}>
                          {totalUnread} unread
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className={`h-8 w-8 ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            {/* Search */}
            <div className="px-3 py-2 border-b border-gray-200 dark:border-zinc-800 flex-shrink-0">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    mode !== "tenant"
                      ? "Search contacts..."
                      : activeTab === "contacts"
                        ? "Search staff..."
                        : activeTab === "groups"
                          ? "Search groups..."
                          : "Search chats or patients..."
                  }
                  className="pl-8 h-8 text-xs"
                />
              </div>
              {mode === "tenant" && (
                <div
                  role="tablist"
                  aria-label="Live chat sections"
                  className="mt-2 grid grid-cols-3 gap-1 rounded-lg bg-gray-100 dark:bg-zinc-900 p-0.5"
                >
                  {(
                    [
                      { id: "chats", label: "Chats", unread: chatTabUnread },
                      { id: "groups", label: "Groups", unread: groupTabUnread },
                      { id: "contacts", label: "Contacts", unread: 0 },
                    ] as const
                  ).map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex items-center justify-center gap-1.5 h-7 rounded-md text-xs transition-colors ${
                          selected
                            ? "bg-white dark:bg-black text-[var(--brand-primary)] shadow-sm"
                            : "text-gray-500 dark:text-zinc-400 hover:text-gray-800 dark:hover:text-zinc-200"
                        }`}
                        style={{ fontWeight: selected ? 600 : 500 }}
                      >
                        {tab.label}
                        {tab.unread > 0 && (
                          <span
                            className="min-w-4 h-4 px-1 rounded-full flex items-center justify-center text-[0.5625rem] text-white"
                            style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                          >
                            {tab.unread}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {mode === "tenant" ? (
              <div className="flex-1 overflow-y-auto">
                {activeTab === "chats" && (
                  <>
                    {chatTabContacts.map((c) => (
                      <ContactRow
                        key={c.id}
                        contact={c}
                        onClick={() => openContact(c)}
                      />
                    ))}

                    {patientTargets.length > 0 && (
                      <div>
                        <SectionLabel icon={MessageCircle} label="Start patient chat" />
                        {patientTargets.map((target) => (
                          <StartTargetRow
                            key={`patient-${target.id}`}
                            target={target}
                            onClick={() => startTargetChat(target)}
                          />
                        ))}
                      </div>
                    )}

                    {chatTabContacts.length === 0 &&
                      patientTargets.length === 0 && (
                        <EmptyState
                          icon={MessageCircle}
                          title={searchQuery ? "No chats found" : "No chats yet"}
                          hint="Open Contacts to message a colleague, or search a patient's name."
                          actionLabel={canWriteChat ? "Open Contacts" : undefined}
                          onAction={() => setActiveTab("contacts")}
                        />
                      )}
                  </>
                )}

                {activeTab === "groups" && (
                  <>
                    {canWriteChat && (
                      <ActionRow
                        icon={UserPlus}
                        label="New group"
                        onClick={() => setGroupEditor({ mode: "create" })}
                      />
                    )}
                    {pinnedContacts.length > 0 && (
                      <div>
                        <SectionLabel icon={Pin} label="Pinned" />
                        {pinnedContacts.map((c) => (
                          <ContactRow
                            key={c.id}
                            contact={c}
                            onClick={() => openContact(c)}
                          />
                        ))}
                      </div>
                    )}
                    {groupTabContacts.length > 0 && (
                      <div>
                        <SectionLabel icon={Users} label="Your groups" />
                        {groupTabContacts.map((c) => (
                          <ContactRow
                            key={c.id}
                            contact={c}
                            onClick={() => openContact(c)}
                          />
                        ))}
                      </div>
                    )}
                    {pinnedContacts.length === 0 &&
                      groupTabContacts.length === 0 && (
                        <EmptyState
                          icon={Users}
                          title="No groups found"
                          hint="Create a group to chat with several colleagues at once."
                        />
                      )}
                  </>
                )}

                {activeTab === "contacts" && (
                  <>
                    {canWriteChat && !searchQuery && (
                      <ActionRow
                        icon={UserPlus}
                        label="New group"
                        onClick={() => setGroupEditor({ mode: "create" })}
                      />
                    )}
                    {filteredStaffContacts.length > 0 && (
                      <div>
                        <SectionLabel
                          icon={ContactIcon}
                          label={`Staff · ${filteredStaffContacts.length}`}
                        />
                        {filteredStaffContacts.map((person) => (
                          <StaffContactRow
                            key={person.id}
                            person={person}
                            disabled={!canWriteChat}
                            onClick={() =>
                              startTargetChat({ ...person, kind: "staff" })
                            }
                          />
                        ))}
                      </div>
                    )}
                    {filteredStaffContacts.length === 0 && (
                      <EmptyState
                        icon={ContactIcon}
                        title={
                          staffLoading
                            ? "Loading staff..."
                            : searchQuery
                              ? "No staff found"
                              : "No other staff yet"
                        }
                      />
                    )}
                  </>
                )}
              </div>
            ) : (
            <div className="flex-1 overflow-y-auto">
              {/* Pinned */}
              {pinnedContacts.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 px-4 pt-3 pb-1">
                    <Pin className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
                    <span
                      className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
                      style={{ fontWeight: 600 }}
                    >
                      Pinned
                    </span>
                  </div>
                  {pinnedContacts.map((c) => (
                    <ContactRow
                      key={c.id}
                      contact={c}
                      onClick={() => openContact(c)}
                    />
                  ))}
                </div>
              )}

              {/* All Conversations */}
              {otherContacts.length > 0 && (
                <div>
                  <div className="flex items-center gap-1.5 px-4 pt-3 pb-1">
                    <Clock className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
                    <span
                      className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
                      style={{ fontWeight: 600 }}
                    >
                      Recent
                    </span>
                  </div>
                  {otherContacts.map((c) => (
                    <ContactRow
                      key={c.id}
                      contact={c}
                      onClick={() => openContact(c)}
                    />
                  ))}
                </div>
              )}

              {filteredContacts.length === 0 && (
                  <div className="px-4 py-12 text-center">
                    <Search className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                    <p
                      className="text-xs text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 500 }}
                    >
                      No contacts found
                    </p>
                  </div>
                )}
            </div>
            )}

            {/* Footer */}
            <div className="px-4 py-2.5 border-t border-gray-200 dark:border-zinc-800 flex-shrink-0 text-center">
              <p className="text-[0.5625rem] text-gray-400 dark:text-zinc-600">
                {mode === "admin"
                  ? "Klinivate Support inbox · clinics' support chats"
                  : "Green dot = online now · tap a contact to start a chat"}
              </p>
            </div>
          </>
        ) : (
          /* ════════════════ CHAT SCREEN VIEW ════════════════ */
          <>
            {/* Chat Header */}
            <div
              className={`${SIDE_PANEL_BRAND_HEADER_CLASS} justify-start px-3`}
            >
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-white/70 hover:text-white hover:bg-white/10 flex-shrink-0"
                onClick={() => setActiveContact(null)}
              >
                <ArrowLeft className="w-4 h-4" />
              </Button>
              <div className="relative flex-shrink-0">
                <Avatar className="w-8 h-8 border-2 border-white/25">
                  {activeContact.avatarUrl ? (
                    <AvatarImage
                      src={activeContact.avatarUrl}
                      alt={activeContact.name}
                      className="object-cover"
                    />
                  ) : null}
                  <AvatarFallback
                    className="text-[0.625rem] bg-white/20 text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {activeContact.initials}
                  </AvatarFallback>
                </Avatar>
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2"
                  style={{
                    borderColor: "var(--brand-primary)",
                    backgroundColor: statusColorMap[activeContact.status],
                  }}
                />
              </div>
              <div className="flex-1 min-w-0">
                <h3
                  className="text-sm text-white truncate"
                  style={{ fontWeight: 600 }}
                >
                  {activeContact.name}
                </h3>
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{
                      backgroundColor: statusColorMap[activeContact.status],
                    }}
                  />
                  <span className="text-[0.625rem] text-white/75">
                    {activeContact.isGroup
                      ? activeContact.status === "online"
                        ? "Someone online"
                        : "No one online"
                      : activeContact.status === "online"
                        ? "Online"
                        : activeContact.status === "away"
                          ? "Away"
                          : "Offline"}{" "}
                    · {activeContact.role}
                    {activeContact.groupMembers
                      ? ` · ${activeContact.groupMembers} members`
                      : ""}
                  </span>
                </div>
              </div>
              {activeContact.type === "tenant_group" && canWriteChat && (
                <div className="flex items-center gap-0.5 flex-shrink-0">
                  {activeContact.canManage && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-white/70 hover:text-white hover:bg-white/10"
                      onClick={() =>
                        setGroupEditor({ mode: "edit", contact: activeContact })
                      }
                      title="Edit group"
                      aria-label="Edit group"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-white/70 hover:text-white hover:bg-white/10"
                    onClick={() => void handleLeaveGroup(activeContact)}
                    title="Leave group"
                    aria-label="Leave group"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </Button>
                </div>
              )}
            </div>

            {/* Messages Area */}
            <div
              ref={messagesScrollRef}
              onScroll={(event) => {
                const list = event.currentTarget;
                isNearBottomRef.current =
                  list.scrollHeight - list.scrollTop - list.clientHeight < 80;
              }}
              className="flex-1 overflow-y-auto px-3 py-3 space-y-1 bg-gray-50 dark:bg-zinc-950"
            >
              {grouped.map((group) => (
                <div key={group.date}>
                  {/* Date divider: the patient side's centred pill */}
                  <div className="flex items-center justify-center my-3">
                    <span
                      className="bg-white dark:bg-zinc-800 text-[0.625rem] text-gray-400 dark:text-zinc-500 px-3 py-1 rounded-full border border-gray-100 dark:border-zinc-700 shadow-sm"
                      style={{ fontWeight: 500 }}
                    >
                      {group.date}
                    </span>
                  </div>

                  {group.msgs.map((msg) => {
                    if (msg.sender === "system") {
                      return (
                        <div key={msg.id} className="flex justify-center my-2">
                          <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-gray-200/60 dark:bg-zinc-800/60">
                            <Bot className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
                            <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                              {msg.text}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    const isUser = msg.sender === "user";
                    // WhatsApp-style sides, mirroring the patient portal: in a
                    // patient chat the whole clinic is on the right.
                    const isRight =
                      liveChatMessageSide({
                        isOwn: isUser,
                        senderType: msg.senderType,
                        conversationType: activeContact.type,
                        mode,
                      }) === "right";

                    return (
                      <div
                        key={msg.id}
                        className={`flex gap-2 mb-3 ${isRight ? "justify-end" : "justify-start"}`}
                      >
                        {!isRight && (
                          <Avatar className="w-6 h-6 mt-1 flex-shrink-0">
                            {msg.agentAvatarUrl ? (
                              <AvatarImage
                                src={msg.agentAvatarUrl}
                                alt={msg.agentName}
                                className="object-cover"
                              />
                            ) : null}
                            <AvatarFallback
                              className="text-[0.5625rem] text-white"
                              style={{
                                backgroundColor: "var(--brand-primary)",
                                fontWeight: 600,
                              }}
                            >
                              {msg.agentAvatar}
                            </AvatarFallback>
                          </Avatar>
                        )}
                        <div
                          className={`max-w-[80%] min-w-0 flex flex-col ${isRight ? "items-end" : "items-start"}`}
                        >
                          {!isUser && (
                            <span
                              className={`text-[0.5625rem] text-gray-500 dark:text-zinc-500 mb-0.5 ${isRight ? "mr-1" : "ml-1"}`}
                              style={{ fontWeight: 500 }}
                            >
                              {msg.agentName}
                            </span>
                          )}
                          <div
                            className={`max-w-full px-3 py-2 rounded-2xl ${
                              isRight
                                ? "rounded-tr-sm text-white"
                                : "rounded-tl-sm bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-gray-800 dark:text-zinc-200"
                            }`}
                            style={
                              isRight
                                ? { backgroundColor: "var(--brand-primary)" }
                                : undefined
                            }
                          >
                            {/* Attachment */}
                            {msg.attachment && (
                              <div
                                className={`flex items-center gap-2 p-2 rounded-lg mb-1.5 ${
                                  isRight
                                    ? "bg-white/15"
                                    : "bg-gray-100 dark:bg-zinc-800"
                                }`}
                              >
                                {msg.attachment.type === "image" ? (
                                  msg.attachment.url ? (
                                    <img
                                      src={msg.attachment.url}
                                      alt={msg.attachment.name}
                                      className="h-16 w-20 shrink-0 rounded-md object-cover"
                                    />
                                  ) : (
                                    <ImageIcon
                                      className={`w-4 h-4 flex-shrink-0 ${isRight ? "text-white/70" : "text-gray-400"}`}
                                    />
                                  )
                                ) : (
                                  <FileText
                                    className={`w-4 h-4 flex-shrink-0 ${isRight ? "text-white/70" : "text-gray-400"}`}
                                  />
                                )}
                                <div className="flex-1 min-w-0">
                                  <p
                                    className={`text-xs truncate ${isRight ? "text-white" : "text-gray-700 dark:text-zinc-300"}`}
                                    style={{ fontWeight: 500 }}
                                  >
                                    {msg.attachment.name}
                                  </p>
                                  <p
                                    className={`text-[0.625rem] ${isRight ? "text-white/60" : "text-gray-400"}`}
                                  >
                                    {msg.attachment.size}
                                  </p>
                                </div>
                                {msg.attachment.url ? (
                                  <a
                                    href={msg.attachment.url}
                                    download={msg.attachment.name}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={`flex-shrink-0 ${isRight ? "text-white/50 hover:text-white/80" : "text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200"}`}
                                    title="Download image"
                                    aria-label={`Download ${msg.attachment.name}`}
                                  >
                                    <Download className="w-3 h-3" />
                                  </a>
                                ) : (
                                  <Download
                                    className={`w-3 h-3 flex-shrink-0 ${isRight ? "text-white/50" : "text-gray-400"}`}
                                  />
                                )}
                              </div>
                            )}
                            <p className="text-[0.8125rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                              {msg.text}
                            </p>
                          </div>
                          <div
                            className={`flex items-center gap-1 mt-0.5 ${isRight ? "mr-1" : "ml-1"}`}
                          >
                            <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500">
                              {formatTime(msg.timestamp)}
                            </span>
                            {isUser && <StatusIcon2 status={msg.status} />}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}

              {/* Typing Indicator */}
              {isTyping && activeContact && (
                <div className="flex gap-2 mb-3">
                  <Avatar className="w-6 h-6 mt-1 flex-shrink-0">
                    {activeContact.avatarUrl ? (
                      <AvatarImage
                        src={activeContact.avatarUrl}
                        alt={activeContact.name}
                        className="object-cover"
                      />
                    ) : null}
                    <AvatarFallback
                      className="text-[0.5625rem] text-white"
                      style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
                    >
                      {activeContact.initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex flex-col items-start">
                    <span
                      className="text-[0.5625rem] text-gray-500 dark:text-zinc-500 mb-0.5 ml-1"
                      style={{ fontWeight: 500 }}
                    >
                      {activeContact.name}
                    </span>
                    <div className="px-4 py-3 rounded-2xl rounded-tl-sm bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                      <div className="flex items-center gap-1">
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-gray-400 dark:bg-zinc-500 animate-bounce"
                          style={{ animationDelay: "0ms" }}
                        />
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-gray-400 dark:bg-zinc-500 animate-bounce"
                          style={{ animationDelay: "150ms" }}
                        />
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-gray-400 dark:bg-zinc-500 animate-bounce"
                          style={{ animationDelay: "300ms" }}
                        />
                      </div>
                    </div>
                    <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 ml-1 mt-0.5">
                      typing...
                    </span>
                  </div>
                </div>
              )}

            </div>

            {/* Quick Replies */}
            {canWriteChat && showQuickReplies && (
              <div className="px-3 py-2 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black flex-shrink-0">
                <p
                  className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mb-1.5"
                  style={{ fontWeight: 500 }}
                >
                  Quick replies
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {quickRepliesFor(activeContact.type, mode).map((qr) => (
                    <button
                      key={qr}
                      onClick={() => handleQuickReply(qr)}
                      className="px-2.5 py-1 text-[0.6875rem] rounded-full border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800 hover:text-gray-900 dark:hover:text-white transition-colors"
                      style={{ fontWeight: 500 }}
                    >
                      {qr}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Input Area */}
            {canWriteChat && (
              <div className="border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black flex-shrink-0">
                {pendingImage && (
                  <div className="px-3 pt-2">
                    <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 p-1.5 dark:border-zinc-800 dark:bg-zinc-900">
                      <img
                        src={pendingImage.url}
                        alt={pendingImage.name}
                        className="h-10 w-12 rounded-md object-cover"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[0.6875rem] font-medium text-gray-700 dark:text-zinc-200">
                          {pendingImage.name}
                        </p>
                        <p className="text-[0.5625rem] text-gray-400">
                          {pendingImage.size}
                        </p>
                      </div>
                      <button
                        type="button"
                        className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-300"
                        onClick={clearPendingImage}
                        title="Remove image"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
                {/* One row, as on the patient side: attach, message, send. */}
                <div className="flex items-end gap-1.5 px-3 pb-3 pt-2">
                  <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    onChange={(event) => void handleFileAttach(event)}
                    accept="image/*"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-8 shrink-0 text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach image"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={`h-9 w-8 shrink-0 ${
                      showQuickReplies
                        ? "text-[var(--brand-primary)]"
                        : "text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300"
                    }`}
                    onClick={() => setShowQuickReplies(!showQuickReplies)}
                    title="Quick replies"
                  >
                    <Clock className="w-3.5 h-3.5" />
                  </Button>
                  <textarea
                    ref={inputRef}
                    value={inputValue}
                    onChange={(e) => handleInputChange(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="Type a message..."
                    rows={1}
                    className="flex-1 resize-none bg-gray-100 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl px-3 py-2 text-sm text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-[var(--brand-primary)] focus:border-[var(--brand-primary)] min-h-[36px] max-h-[100px] scrollbar-none"
                    style={{ overflow: "auto" }}
                    onInput={(e) => {
                      const el = e.target as HTMLTextAreaElement;
                      el.style.height = "36px";
                      el.style.height = Math.min(el.scrollHeight, 100) + "px";
                    }}
                  />
                  <Button
                    size="icon"
                    className="h-9 w-9 rounded-xl flex-shrink-0 text-white"
                    style={{
                      backgroundColor:
                        inputValue.trim() || pendingImage ? "var(--brand-primary)" : "#9ca3af",
                      cursor:
                        inputValue.trim() || pendingImage ? "pointer" : "default",
                    }}
                    onClick={handleSend}
                    disabled={(!inputValue.trim() && !pendingImage) || isSending}
                  >
                    <Send className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}

/* ─────────────────── Contact Row ─────────────────── */

function ContactRow({
  contact,
  onClick,
}: {
  contact: Contact;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors group text-left"
    >
      {/* Avatar */}
      <div className="relative flex-shrink-0">
        <Avatar className="w-9 h-9">
          {contact.avatarUrl ? (
            <AvatarImage
              src={contact.avatarUrl}
              alt={contact.name}
              className="object-cover"
            />
          ) : null}
          <AvatarFallback
            className="text-[0.6875rem] text-white"
            style={{
              backgroundColor: contact.isGroup ? "#6366f1" : "var(--brand-primary)",
              fontWeight: 600,
            }}
          >
            {contact.initials}
          </AvatarFallback>
        </Avatar>
        {contact.isGroup ? (
          <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-gray-100 dark:bg-zinc-900 flex items-center justify-center border border-gray-200 dark:border-zinc-700">
            <Users className="w-2.5 h-2.5 text-gray-500 dark:text-zinc-400" />
          </span>
        ) : (
          <span
            className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-black"
            style={{ backgroundColor: statusColorMap[contact.status] }}
          />
        )}
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-sm text-gray-900 dark:text-white truncate group-hover:text-[var(--brand-primary)] transition-colors"
            style={{ fontWeight: contact.unread > 0 ? 600 : 500 }}
          >
            {contact.name}
          </span>
          {contact.lastMessageTime ? (
            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 flex-shrink-0">
              {formatRelativeTime(contact.lastMessageTime)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2 mt-0.5">
          <p
            className={`text-xs truncate ${
              contact.unread > 0
                ? "text-gray-700 dark:text-zinc-300"
                : "text-gray-500 dark:text-zinc-500"
            }`}
            style={contact.unread > 0 ? { fontWeight: 500 } : undefined}
          >
            {contact.lastMessage}
          </p>
          {contact.unread > 0 && (
            <span
              className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[0.625rem] text-white"
              style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
            >
              {contact.unread}
            </span>
          )}
        </div>
        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-0.5">
          {contact.role}
          {contact.groupMembers ? ` · ${contact.groupMembers} members` : ""}
        </p>
      </div>
    </button>
  );
}

function StartTargetRow({
  target,
  onClick,
}: {
  target: StartTarget;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors group text-left"
    >
      <div className="relative flex-shrink-0">
        <Avatar className="w-9 h-9">
          {target.avatarUrl ? (
            <AvatarImage
              src={target.avatarUrl}
              alt={target.displayName}
              className="object-cover"
            />
          ) : null}
          <AvatarFallback
            className="text-[0.6875rem] text-white"
            style={{
              backgroundColor: target.kind === "staff" ? "#6366f1" : "var(--brand-primary)",
              fontWeight: 600,
            }}
          >
            {target.initials}
          </AvatarFallback>
        </Avatar>
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-sm text-gray-900 dark:text-white truncate group-hover:text-[var(--brand-primary)] transition-colors"
            style={{ fontWeight: 500 }}
          >
            {target.displayName}
          </span>
          <span className="text-[0.625rem] text-[var(--brand-primary)] flex-shrink-0">
            Start
          </span>
        </div>
        <p className="text-xs truncate text-gray-500 dark:text-zinc-500 mt-0.5">
          {target.roleLabel}
        </p>
        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-0.5">
          {target.departmentLabel}
        </p>
      </div>
    </button>
  );
}

function SectionLabel({
  icon: Icon,
  label,
}: {
  icon: typeof Users;
  label: string;
}) {
  return (
    <div className="flex items-center gap-1.5 px-4 pt-3 pb-1">
      <Icon className="w-3 h-3 text-gray-400 dark:text-zinc-500" />
      <span
        className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
        style={{ fontWeight: 600 }}
      >
        {label}
      </span>
    </div>
  );
}

function ActionRow({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Users;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors text-left"
    >
      <span
        className="w-9 h-9 rounded-full flex items-center justify-center text-white flex-shrink-0"
        style={{ backgroundColor: "var(--brand-primary)" }}
      >
        <Icon className="w-4 h-4" />
      </span>
      <span
        className="text-sm text-gray-900 dark:text-white"
        style={{ fontWeight: 600 }}
      >
        {label}
      </span>
    </button>
  );
}

function EmptyState({
  icon: Icon,
  title,
  hint,
  actionLabel,
  onAction,
}: {
  icon: typeof Users;
  title: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="px-6 py-12 text-center">
      <Icon className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
      <p
        className="text-xs text-gray-500 dark:text-zinc-400"
        style={{ fontWeight: 500 }}
      >
        {title}
      </p>
      {hint && (
        <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-1">
          {hint}
        </p>
      )}
      {actionLabel && onAction && (
        <Button
          variant="outline"
          size="sm"
          className="mt-3 h-7 text-xs"
          onClick={onAction}
        >
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

/** One colleague on the Contacts tab: tap to open (or start) the 1:1 chat. */
function StaffContactRow({
  person,
  disabled,
  onClick,
}: {
  person: LiveChatStartTarget;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors group text-left disabled:cursor-default disabled:hover:bg-transparent"
    >
      <div className="relative flex-shrink-0">
        <Avatar className="w-9 h-9">
          {person.avatarUrl ? (
            <AvatarImage
              src={person.avatarUrl}
              alt={person.displayName}
              className="object-cover"
            />
          ) : null}
          <AvatarFallback
            className="text-[0.6875rem] text-white"
            style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}
          >
            {person.initials}
          </AvatarFallback>
        </Avatar>
        <span
          className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white dark:border-black"
          style={{
            backgroundColor: person.isOnline
              ? statusColorMap.online
              : statusColorMap.offline,
          }}
        />
      </div>
      <div className="flex-1 min-w-0">
        <span
          className="block text-sm text-gray-900 dark:text-white truncate group-hover:text-[var(--brand-primary)] transition-colors"
          style={{ fontWeight: 500 }}
        >
          {person.displayName}
        </span>
        <p className="text-xs truncate text-gray-500 dark:text-zinc-500 mt-0.5">
          {person.roleLabel} · {person.departmentLabel}
        </p>
      </div>
      {person.isOnline && (
        <span className="text-[0.625rem] text-emerald-600 dark:text-emerald-400 flex-shrink-0">
          Online
        </span>
      )}
    </button>
  );
}
