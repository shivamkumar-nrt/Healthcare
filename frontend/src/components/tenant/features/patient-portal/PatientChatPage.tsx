"use client";
import { useState, useRef, useEffect, useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Search,
  Send,
  Image as ImageIcon,
  ArrowLeft,
  CheckCheck,
  Check,
  FileText,
  Download,
  Shield,
  Info,
  X,
  MessageSquare,
  Calendar as CalendarIcon,
  Contact as ContactIcon,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { usePatientPortalData } from "@/components/tenant/features/patient-portal/patient-portal-context";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { PortalDesktopShell } from "@/components/tenant/features/patient-portal/desktop/portal-desktop-ui";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";
import {
  createLiveChatSocket,
  getPatientLiveChatConversation,
  getPatientLiveChatTyping,
  listPatientLiveChatContacts,
  listPatientLiveChatConversations,
  markPatientLiveChatRead,
  sendPatientLiveChatMessage,
  setPatientLiveChatTyping,
  startPatientStaffLiveChat,
  type LiveChatConversation,
  type LiveChatMessage,
  type LiveChatStartTarget,
} from "@/services/live-chat.service";

interface Message {
  id: string;
  sender: "patient" | "doctor" | "system";
  senderName?: string;
  senderInitials?: string;
  senderAvatarUrl?: string | null;
  text: string;
  time: string;
  date: string;
  status?: "sent" | "delivered" | "read";
  attachment?: {
    type: "image" | "file";
    name: string;
    size: string;
    url?: string;
  };
}

interface Conversation {
  id: string;
  doctorName: string;
  doctorAvatar: string;
  doctorAvatarUrl: string | null;
  department: string;
  clinicName: string;
  lastMessage: string;
  lastMessageTime: string;
  unread: number;
  online: boolean;
  typing: boolean;
  messages: Message[];
}

const LIVE_CHAT_ACTIVE_POLL_INTERVAL_MS = 3000;
const LIVE_CHAT_TYPING_STOP_DELAY_MS = 1500;

type PendingImageAttachment = {
  name: string;
  size: string;
  url: string;
  dataUrl: string;
};

const getStatusIcon = (status?: string) => {
  if (status === "read")
    return <CheckCheck className="w-3.5 h-3.5 text-[var(--brand-primary)]" />;
  if (status === "delivered")
    return <CheckCheck className="w-3.5 h-3.5 text-gray-400" />;
  if (status === "sent") return <Check className="w-3.5 h-3.5 text-gray-400" />;
  return null;
};

function formatMessageTime(iso: string): string {
  return new Date(iso)
    .toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    })
    .toUpperCase();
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

function mapConversation(conversation: LiveChatConversation): Conversation {
  return {
    id: conversation.id,
    doctorName: conversation.displayName,
    doctorAvatar: conversation.initials,
    doctorAvatarUrl: null,
    department: conversation.roleLabel,
    clinicName: conversation.tenantName || conversation.displayName,
    lastMessage: conversation.lastMessage,
    lastMessageTime: conversation.lastMessageAt
      ? formatMessageTime(conversation.lastMessageAt)
      : "",
    unread: conversation.unread,
    // The server's: whether anyone at the clinic has live chat open now.
    online: conversation.isOnline,

    typing: false,
    messages: [],
  };
}

function mapMessage(message: LiveChatMessage): Message {
  return {
    id: message.id,
    sender: message.senderType === "patient" ? "patient" : "doctor",
    senderName: message.senderName,
    senderInitials: message.senderInitials,
    senderAvatarUrl: message.senderAvatarUrl,
    text: message.body,
    time: formatMessageTime(message.createdAt),
    date: message.createdAt.slice(0, 10),
    status: message.deliveryStatus,
    attachment: message.attachment
      ? {
          type: "image",
          name: message.attachment.name,
          size: message.attachment.size,
          url: message.attachment.url,
        }
      : undefined,
  };
}

function withDoctorIdentity(
  conversation: Conversation,
  messages: Message[],
): Conversation {
  const latestDoctorMessage = [...messages]
    .reverse()
    .find(
      (message) =>
        message.sender === "doctor" &&
        (message.senderName ||
          message.senderInitials ||
          message.senderAvatarUrl),
    );

  return {
    ...conversation,
    doctorName: latestDoctorMessage?.senderName || conversation.doctorName,
    doctorAvatar:
      latestDoctorMessage?.senderInitials || conversation.doctorAvatar,
    doctorAvatarUrl:
      latestDoctorMessage?.senderAvatarUrl || conversation.doctorAvatarUrl,
    messages,
  };
}

const groupMessagesByDate = (msgs: Message[]) => {
  const groups: { date: string; label: string; messages: Message[] }[] = [];
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(now.getDate() - 1);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);
  msgs.forEach((m) => {
    let label = m.date;
    if (m.date === today) label = "Today";
    else if (m.date === yesterday) label = "Yesterday";
    else
      label = new Date(m.date).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });

    const existing = groups.find((g) => g.date === m.date);
    if (existing) existing.messages.push(m);
    else groups.push({ date: m.date, label, messages: [m] });
  });
  return groups;
};

export function PatientChatPage({
  embedded = false,
}: {
  /** Shown inside Home's Messages view: the conversation pane alone. */
  embedded?: boolean;
} = {}) {
  const { portalData } = usePatientPortalData();
  const { patient } = portalData;
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeConvId = searchParams.get("id") || "";
  const [search, setSearch] = useState("");
  const [messageInput, setMessageInput] = useState("");
  const [convos, setConvos] = useState<Conversation[]>([]);
  // Chats: conversations so far. Contacts: the clinic's staff, tap to chat.
  const [listTab, setListTab] = useState<"chats" | "contacts">("chats");
  const [contacts, setContacts] = useState<LiveChatStartTarget[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [startingContactId, setStartingContactId] = useState<string | null>(
    null,
  );
  const [showInfo, setShowInfo] = useState(false);
  const [pendingImage, setPendingImage] =
    useState<PendingImageAttachment | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const lastScrolledConvIdRef = useRef<string | null>(null);
  const isNearBottomRef = useRef(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const typingStopTimeoutRef = useRef<number | null>(null);

  const activeConvo = convos.find((c) => c.id === activeConvId);

  const filteredConvos = convos.filter(
    (c) =>
      search === "" ||
      c.doctorName.toLowerCase().includes(search.toLowerCase()) ||
      c.department.toLowerCase().includes(search.toLowerCase()) ||
      c.clinicName.toLowerCase().includes(search.toLowerCase()),
  );

  const totalUnread = convos.reduce((acc, c) => acc + c.unread, 0);

  const filteredContacts = contacts.filter(
    (person) =>
      search === "" ||
      [
        person.displayName,
        person.roleLabel,
        person.departmentLabel,
        person.tenantName ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  // Name the clinic on each contact only when the patient has more than one.
  const showContactClinic =
    new Set(contacts.map((person) => person.tenantId)).size > 1;

  useEffect(() => {
    if (listTab !== "contacts") return;
    let isMounted = true;
    const timer = window.setTimeout(() => {
      setContactsLoading(true);
      listPatientLiveChatContacts()
        .then((items) => {
          if (isMounted) setContacts(items);
        })
        .catch(() => {
          if (isMounted) toast.error("Could not load the clinic's staff.");
        })
        .finally(() => {
          if (isMounted) setContactsLoading(false);
        });
    }, 0);
    return () => {
      isMounted = false;
      window.clearTimeout(timer);
    };
  }, [listTab]);

  // Only the message list scrolls to the latest message. scrollIntoView and a
  // plain focus() also scrolled the page itself, so opening a chat from Home's
  // Messages view dragged the whole portal down past the conversation.
  // A new message is followed only when the reader is already at the bottom:
  // someone who scrolled up to read is not pulled back down by it.
  useEffect(() => {
    const list = messagesScrollRef.current;
    if (!list) return;
    const opening = lastScrolledConvIdRef.current !== activeConvId;
    lastScrolledConvIdRef.current = activeConvId;
    if (!opening && !isNearBottomRef.current) return;
    list.scrollTo({
      top: list.scrollHeight,
      behavior: opening ? "auto" : "smooth",
    });
    isNearBottomRef.current = true;
  }, [activeConvo?.messages.length, activeConvId]);

  // Focus the message box once, when a conversation is opened. Keyed on the
  // conversation object it re-ran on every poll (a new object each refresh)
  // and pulled the cursor out of "Search conversations" mid-typing.
  const lastFocusedConvIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeConvId) lastFocusedConvIdRef.current = null;
    if (!activeConvo || lastFocusedConvIdRef.current === activeConvId) return;
    lastFocusedConvIdRef.current = activeConvId;
    inputRef.current?.focus({ preventScroll: true });
  }, [activeConvo, activeConvId]);

  const refreshActiveConversation = useCallback(
    async (conversationId: string, options: { markAsRead?: boolean } = {}) => {
      const detail = await getPatientLiveChatConversation(conversationId);
      const mappedConversation = mapConversation(detail.conversation);
      const mappedMessages = detail.messages.map(mapMessage);

      setConvos((prev) =>
        prev.map((conversation) =>
          conversation.id === conversationId
            ? withDoctorIdentity(
                {
                  ...mappedConversation,
                  doctorAvatarUrl: conversation.doctorAvatarUrl,
                  typing: conversation.typing,
                  unread: options.markAsRead ? 0 : mappedConversation.unread,
                  messages: mappedMessages,
                },
                mappedMessages,
              )
            : conversation,
        ),
      );

      if (options.markAsRead) {
        await markPatientLiveChatRead(conversationId);
      }
    },
    [],
  );

  const refreshTypingState = useCallback(async (conversationId: string) => {
    const state = await getPatientLiveChatTyping(conversationId);
    setConvos((prev) =>
      prev.map((conversation) =>
        conversation.id === conversationId
          ? { ...conversation, typing: state.isTyping }
          : conversation,
      ),
    );
  }, []);

  useEffect(() => {
    let isMounted = true;
    listPatientLiveChatConversations()
      .then((items) => {
        if (!isMounted) return;
        setConvos(items.map(mapConversation));
      })
      .catch(() => {
        if (!isMounted) return;
        setConvos([]);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!activeConvId) return;

    const timeoutId = window.setTimeout(() => {
      void refreshActiveConversation(activeConvId, { markAsRead: true }).catch(
        () => undefined,
      );
    }, 0);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [activeConvId, refreshActiveConversation]);

  useEffect(() => {
    if (!activeConvId) return;

    const intervalId = window.setInterval(() => {
      void refreshActiveConversation(activeConvId, { markAsRead: true }).catch(
        () => undefined,
      );
      void refreshTypingState(activeConvId).catch(() => undefined);
    }, LIVE_CHAT_ACTIVE_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [activeConvId, refreshActiveConversation, refreshTypingState]);

  useEffect(() => {
    if (!activeConvId) return;

    const socket = createLiveChatSocket({ asPatient: true });
    socketRef.current = socket;
    socket.addEventListener("open", () => {
      socket.send(
        JSON.stringify({ type: "subscribe", conversationId: activeConvId }),
      );
    });
    socket.addEventListener("message", (event) => {
      const payload = JSON.parse(String(event.data)) as {
        type?: string;
        conversationId?: string;
        message?: LiveChatMessage;
        readState?: { readerType?: string };
        isTyping?: boolean;
      };
      if (payload.conversationId !== activeConvId) return;
      if (payload.type === "message.created" && payload.message) {
        const mappedMessage = mapMessage(payload.message);
        setConvos((prev) =>
          prev.map((conversation) =>
            conversation.id === activeConvId
              ? {
                  ...conversation,
                  messages: [
                    ...conversation.messages.filter(
                      (message) => message.id !== mappedMessage.id,
                    ),
                    mappedMessage,
                  ],
                  lastMessage: mappedMessage.text,
                  lastMessageTime: mappedMessage.time,
                }
              : conversation,
          ),
        );
      }
      if (payload.type === "read.updated" && payload.readState) {
        setConvos((prev) =>
          prev.map((conversation) =>
            conversation.id === activeConvId
              ? {
                  ...conversation,
                  messages: conversation.messages.map((message) =>
                    (payload.readState?.readerType === "tenant" ||
                      payload.readState?.readerType === "admin") &&
                    message.sender === "patient"
                      ? { ...message, status: "read" }
                      : message,
                  ),
                }
              : conversation,
          ),
        );
      }
      if (payload.type === "typing.updated") {
        setConvos((prev) =>
          prev.map((conversation) =>
            conversation.id === activeConvId
              ? { ...conversation, typing: payload.isTyping === true }
              : conversation,
          ),
        );
      }
    });

    return () => {
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      socket.close();
    };
  }, [activeConvId]);

  const sendTypingState = useCallback(
    async (isTypingNow: boolean) => {
      if (!activeConvId) return;
      const payload = JSON.stringify({
        type: "typing",
        conversationId: activeConvId,
        isTyping: isTypingNow,
      });
      if (socketRef.current?.readyState === WebSocket.OPEN) {
        socketRef.current.send(payload);
      }
      await setPatientLiveChatTyping(activeConvId, isTypingNow);
    },
    [activeConvId],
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

  useEffect(() => {
    if (!activeConvId) return;
    return () => {
      if (typingStopTimeoutRef.current) {
        window.clearTimeout(typingStopTimeoutRef.current);
        typingStopTimeoutRef.current = null;
      }
      void sendTypingState(false).catch(() => undefined);
    };
  }, [activeConvId, sendTypingState]);

  const sendMessage = async () => {
    if ((!messageInput.trim() && !pendingImage) || !activeConvId) return;
    const text = messageInput.trim();
    setMessageInput("");
    if (typingStopTimeoutRef.current) {
      window.clearTimeout(typingStopTimeoutRef.current);
      typingStopTimeoutRef.current = null;
    }
    void sendTypingState(false).catch(() => undefined);
    const sent = await sendPatientLiveChatMessage(
      activeConvId,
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
    const sentMessage = mapMessage(sent);
    const newMsg = {
      ...sentMessage,
      text: text || sentMessage.text,
    };
    clearPendingImage();
    // Your own message always takes you to the bottom.
    isNearBottomRef.current = true;
    setConvos((prev) =>
      prev.map((c) =>
        c.id === activeConvId
          ? {
              ...c,
              messages: [
                ...c.messages.filter((message) => message.id !== newMsg.id),
                newMsg,
              ],
              lastMessage: newMsg.text,
              lastMessageTime: newMsg.time,
            }
          : c,
      ),
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleMessageInputChange = (value: string) => {
    setMessageInput(value);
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

  const handleImageAttach = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !file.type.startsWith("image/")) return;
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

  const messageGroups = activeConvo
    ? groupMessagesByDate(activeConvo.messages)
    : [];
  const setConversationId = (id: string | null) => {
    if (id) {
      setConvos((prev) =>
        prev.map((c) => (c.id === id ? { ...c, typing: false, unread: 0 } : c)),
      );
    }
    const params = new URLSearchParams(searchParams.toString());
    if (id) {
      params.set("id", id);
    } else {
      params.delete("id");
    }
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  };

  /** Open (or start) the 1:1 chat with one staff member. */
  const startContactChat = async (person: LiveChatStartTarget) => {
    if (startingContactId) return;
    setStartingContactId(person.id);
    try {
      const detail = await startPatientStaffLiveChat(person.id);
      const mappedMessages = detail.messages.map(mapMessage);
      const conversation = withDoctorIdentity(
        { ...mapConversation(detail.conversation), messages: mappedMessages },
        mappedMessages,
      );
      setConvos((prev) => [
        conversation,
        ...prev.filter((item) => item.id !== conversation.id),
      ]);
      setListTab("chats");
      setSearch("");
      setConversationId(conversation.id);
    } catch {
      toast.error(`Could not start a chat with ${person.displayName}.`);
    } finally {
      setStartingContactId(null);
    }
  };

  /*
   * Messages sits inside the same screen as every other section: the patient
   * strip and the section row stay above it, and the conversation pane fills
   * what is left. On a phone the strip is hidden and chat is full screen, as
   * before.
   */
  return (
    <PortalDesktopShell
      fill
      desktopOnly={false}
      showBook={false}
      bare={embedded}
      bareClassName="h-full"
      contentClassName="min-h-0 w-full flex-1 lg:h-[calc(100vh-var(--portal-chrome-h,0px)-var(--portal-page-topbar-h,0px)-96px)] lg:min-h-[480px] lg:flex-none"
    >
    <div className="h-full flex flex-col overflow-hidden lg:rounded-[14px] lg:border lg:border-gray-200 lg:dark:border-zinc-800">
      <div className="flex-1 flex overflow-hidden">
        <div className="flex h-full w-full">
          {/* ── Left: Conversations List ── */}
          <div
            className={`w-full md:w-[340px] md:border-r border-gray-200 dark:border-zinc-800 flex flex-col shrink-0 bg-white dark:bg-zinc-900 ${activeConvId ? "hidden md:flex" : "flex"}`}
          >
            {/* List Header */}
            <div className="p-4 border-b border-gray-100 dark:border-zinc-800">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <button
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-zinc-200 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
                    onClick={() => router.push(patientPortalRoutes.home)}
                    title="Back to portal"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <h2
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 700 }}
                  >
                    Messages
                  </h2>
                  {totalUnread > 0 && (
                    <span
                      className="bg-[var(--brand-primary)] text-white text-[0.625rem] px-1.5 py-0.5 rounded-full"
                      style={{ fontWeight: 600 }}
                    >
                      {totalUnread}
                    </span>
                  )}
                </div>
              </div>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                <Input
                  placeholder={
                    listTab === "contacts"
                      ? "Search doctors and staff..."
                      : "Search conversations..."
                  }
                  className="pl-9 h-8 rounded-lg bg-gray-100 dark:bg-zinc-800/50 border-gray-200 dark:border-zinc-800 text-xs"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div
                role="tablist"
                aria-label="Messages sections"
                className="mt-3 grid grid-cols-2 gap-1 rounded-lg bg-gray-100 dark:bg-zinc-800/50 p-0.5"
              >
                {(
                  [
                    { id: "chats", label: "Chats", count: totalUnread },
                    { id: "contacts", label: "Contacts", count: 0 },
                  ] as const
                ).map((tab) => {
                  const selected = listTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setListTab(tab.id)}
                      className={`flex items-center justify-center gap-1.5 h-7 rounded-md text-xs transition-colors ${
                        selected
                          ? "bg-white dark:bg-zinc-900 text-[var(--brand-primary)] shadow-sm"
                          : "text-gray-500 dark:text-zinc-400 hover:text-gray-800 dark:hover:text-zinc-200"
                      }`}
                      style={{ fontWeight: selected ? 600 : 500 }}
                    >
                      {tab.label}
                      {tab.count > 0 && (
                        <span
                          className="min-w-4 h-4 px-1 rounded-full flex items-center justify-center text-[0.5625rem] text-white bg-[var(--brand-primary)]"
                          style={{ fontWeight: 600 }}
                        >
                          {tab.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Conversations */}
            <div className="flex-1 overflow-y-auto">
              {listTab === "contacts" ? (
                filteredContacts.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center px-4">
                    <ContactIcon className="w-10 h-10 text-gray-200 dark:text-zinc-700 mb-3" />
                    <p className="text-xs text-gray-500">
                      {contactsLoading
                        ? "Loading doctors and staff..."
                        : "No doctors or staff found"}
                    </p>
                  </div>
                ) : (
                  filteredContacts.map((person) => (
                    <button
                      key={person.id}
                      type="button"
                      disabled={startingContactId !== null}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left transition-colors border-b border-gray-50 dark:border-zinc-800/50 hover:bg-gray-50 dark:hover:bg-zinc-800/40 disabled:opacity-60"
                      onClick={() => void startContactChat(person)}
                    >
                      <div className="relative shrink-0">
                        <Avatar className="w-10 h-10">
                          <AvatarFallback
                            className="text-white text-[0.625rem]"
                            style={{
                              backgroundColor: "var(--brand-primary)",
                              fontWeight: 600,
                            }}
                          >
                            {person.initials}
                          </AvatarFallback>
                        </Avatar>
                        {person.isOnline && (
                          <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full ring-2 ring-white dark:ring-zinc-900" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p
                          className="text-[0.75rem] text-gray-900 dark:text-white truncate"
                          style={{ fontWeight: 600 }}
                        >
                          {person.displayName}
                        </p>
                        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">
                          {person.roleLabel}
                          {showContactClinic && person.tenantName
                            ? ` · ${person.tenantName}`
                            : ""}
                        </p>
                      </div>
                      <span className="text-[0.625rem] text-[var(--brand-primary)] shrink-0">
                        {startingContactId === person.id ? "Opening..." : "Chat"}
                      </span>
                    </button>
                  ))
                )
              ) : filteredConvos.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center px-4">
                  <MessageSquare className="w-10 h-10 text-gray-200 dark:text-zinc-700 mb-3" />
                  <p className="text-xs text-gray-500">
                    No conversations found
                  </p>
                  <button
                    type="button"
                    className="mt-2 text-xs text-[var(--brand-primary)] hover:underline"
                    onClick={() => setListTab("contacts")}
                  >
                    Message a doctor or staff member
                  </button>
                </div>
              ) : (
                filteredConvos.map((convo) => {
                  const isActive = activeConvId === convo.id;
                  return (
                    <button
                      key={convo.id}
                      className={`w-full flex items-start gap-3 px-4 py-3 text-left transition-colors border-b border-gray-50 dark:border-zinc-800/50 ${
                        isActive
                          ? "bg-[var(--brand-primary)]/[0.05] border-l-2 border-l-[var(--brand-primary)]"
                          : "hover:bg-gray-50 dark:hover:bg-zinc-800/40 border-l-2 border-l-transparent"
                      }`}
                      onClick={() => setConversationId(convo.id)}
                    >
                      <div className="relative shrink-0">
                        <Avatar className="w-10 h-10">
                          {convo.doctorAvatarUrl ? (
                            <AvatarImage
                              src={convo.doctorAvatarUrl}
                              className="object-cover"
                            />
                          ) : null}
                          <AvatarFallback
                            className="text-white text-[0.625rem]"
                            style={{
                              backgroundColor:
                                convo.id === "conv-6" ? "#059669" : "var(--brand-primary)",
                              fontWeight: 600,
                            }}
                          >
                            {convo.doctorAvatar}
                          </AvatarFallback>
                        </Avatar>
                        {convo.online && (
                          <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-emerald-500 rounded-full ring-2 ring-white dark:ring-zinc-900" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between mb-0.5">
                          <span
                            className="text-[0.75rem] text-gray-900 dark:text-white truncate"
                            style={{ fontWeight: 600 }}
                          >
                            {convo.doctorName}
                          </span>
                          <span
                            className={`text-[0.625rem] shrink-0 ml-2 ${convo.unread > 0 ? "text-[var(--brand-primary)]" : "text-gray-400"}`}
                            style={{ fontWeight: convo.unread > 0 ? 600 : 400 }}
                          >
                            {convo.lastMessageTime}
                          </span>
                        </div>
                        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">
                          {convo.department}
                        </p>
                        <div className="flex items-center justify-between mt-0.5">
                          <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 truncate flex-1">
                            {convo.lastMessage}
                          </p>
                          {convo.unread > 0 && (
                            <span
                              className="ml-2 bg-[var(--brand-primary)] text-white text-[0.5625rem] min-w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0"
                              style={{ fontWeight: 600 }}
                            >
                              {convo.unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* ── Right: Chat Area ── */}
          <div
            className={`flex-1 flex flex-col bg-white dark:bg-zinc-900 min-w-0 ${!activeConvId ? "hidden md:flex" : "flex"}`}
          >
            {!activeConvo ? (
              /* Empty State */
              <div className="flex-1 flex flex-col items-center justify-center text-center px-4">
                <div className="w-16 h-16 rounded-2xl bg-[var(--brand-primary)]/10 flex items-center justify-center mb-4">
                  <MessageSquare className="w-8 h-8 text-[var(--brand-primary)]" />
                </div>
                <h3
                  className="text-sm text-gray-900 dark:text-white mb-1"
                  style={{ fontWeight: 600 }}
                >
                  Select a conversation
                </h3>
                <p className="text-xs text-gray-500 dark:text-zinc-400 max-w-xs">
                  Choose a conversation from the left, or open Contacts to
                  message a doctor or staff member directly
                </p>
              </div>
            ) : (
              <>
                {/* Chat Header */}
                <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                  <button
                    className="md:hidden w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
                    onClick={() => setConversationId(null)}
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="relative">
                    <Avatar className="w-9 h-9">
                      {activeConvo.doctorAvatarUrl ? (
                        <AvatarImage
                          src={activeConvo.doctorAvatarUrl}
                          className="object-cover"
                        />
                      ) : null}
                      <AvatarFallback
                        className="text-white text-[0.625rem]"
                        style={{
                          backgroundColor:
                            activeConvo.id === "conv-6" ? "#059669" : "var(--brand-primary)",
                          fontWeight: 600,
                        }}
                      >
                        {activeConvo.doctorAvatar}
                      </AvatarFallback>
                    </Avatar>
                    {activeConvo.online && (
                      <span className="absolute bottom-0 right-0 w-2 h-2 bg-emerald-500 rounded-full ring-[1.5px] ring-white dark:ring-zinc-900" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p
                      className="text-[0.8125rem] text-gray-900 dark:text-white truncate"
                      style={{ fontWeight: 600 }}
                    >
                      {activeConvo.doctorName}
                    </p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">
                      <span>{activeConvo.clinicName}</span>
                      <span className="hidden">
                        {false ? (
                          <span
                            className="text-[var(--brand-primary)]"
                            style={{ fontWeight: 500 }}
                          >
                            typing...
                          </span>
                        ) : false ? (
                          <span className="text-emerald-500">Online</span>
                        ) : (
                          `${activeConvo.department} · ${activeConvo.clinicName}`
                        )}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${showInfo ? "text-[var(--brand-primary)] bg-[var(--brand-primary)]/10" : "text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800"}`}
                      onClick={() => setShowInfo(!showInfo)}
                    >
                      <Info className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Chat Body */}
                <div className="flex-1 flex overflow-hidden">
                  {/* Messages */}
                  <div
                    ref={messagesScrollRef}
                    onScroll={(event) => {
                      const list = event.currentTarget;
                      isNearBottomRef.current =
                        list.scrollHeight - list.scrollTop - list.clientHeight <
                        80;
                    }}
                    className="flex-1 min-w-0 overflow-y-auto px-4 py-3 space-y-1 bg-[#f8f9fb] dark:bg-zinc-950/50"
                  >
                    {/* E2E encryption notice */}
                    <div className="flex justify-center mb-4">
                      <div
                        className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-900/10 text-amber-700 dark:text-amber-400 rounded-full px-3 py-1.5 text-[0.625rem]"
                        style={{ fontWeight: 500 }}
                      >
                        <Shield className="w-3 h-3" />
                        Messages are end-to-end encrypted
                      </div>
                    </div>

                    {messageGroups.map((group) => (
                      <div key={group.date}>
                        {/* Date divider */}
                        <div className="flex items-center justify-center my-3">
                          <span
                            className="bg-white dark:bg-zinc-800 text-[0.625rem] text-gray-400 dark:text-zinc-500 px-3 py-1 rounded-full border border-gray-100 dark:border-zinc-700 shadow-sm"
                            style={{ fontWeight: 500 }}
                          >
                            {group.label}
                          </span>
                        </div>

                        {group.messages.map((msg) => {
                          if (msg.sender === "system") {
                            return (
                              <div
                                key={msg.id}
                                className="flex justify-center my-2"
                              >
                                <span
                                  className="bg-[var(--brand-primary)]/[0.06] text-[var(--brand-primary)] dark:text-[var(--brand-primary)]/80 text-[0.625rem] px-3 py-1.5 rounded-lg max-w-xs text-center"
                                  style={{ fontWeight: 500 }}
                                >
                                  {msg.text}
                                </span>
                              </div>
                            );
                          }

                          const isPatient = msg.sender === "patient";
                          return (
                            <motion.div
                              key={msg.id}
                              initial={{ opacity: 0, y: 5 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ duration: 0.15 }}
                              className={`flex gap-2 mb-3 ${isPatient ? "justify-end" : "justify-start"}`}
                            >
                              {!isPatient && (
                                <Avatar className="w-6 h-6 mt-1 flex-shrink-0">
                                  {msg.senderAvatarUrl ? (
                                    <AvatarImage
                                      src={msg.senderAvatarUrl}
                                      className="object-cover"
                                    />
                                  ) : null}
                                  <AvatarFallback className="bg-[var(--brand-primary)] text-[0.5625rem] text-white">
                                    {msg.senderInitials ||
                                      activeConvo.doctorAvatar}
                                  </AvatarFallback>
                                </Avatar>
                              )}
                              <div
                                className={`max-w-[80%] min-w-0 flex flex-col ${isPatient ? "items-end" : "items-start"}`}
                              >
                                {!isPatient && (
                                  <span
                                    className="text-[0.5625rem] text-gray-500 dark:text-zinc-500 mb-0.5 ml-1"
                                    style={{ fontWeight: 500 }}
                                  >
                                    {msg.senderName || activeConvo.doctorName}
                                  </span>
                                )}
                                <div
                                  className={`max-w-full px-3 py-2 rounded-2xl ${
                                    isPatient
                                      ? "rounded-tr-sm text-white"
                                      : "rounded-tl-sm bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 text-gray-800 dark:text-zinc-200"
                                  }`}
                                  style={
                                    isPatient
                                      ? { backgroundColor: "var(--brand-primary)" }
                                      : undefined
                                  }
                                >
                                  {msg.attachment && (
                                    <div
                                      className={`flex items-center gap-2 p-2 rounded-lg mb-1.5 ${
                                        isPatient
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
                                            className={`w-4 h-4 flex-shrink-0 ${isPatient ? "text-white/70" : "text-gray-400"}`}
                                          />
                                        )
                                      ) : (
                                        <FileText
                                          className={`w-4 h-4 flex-shrink-0 ${isPatient ? "text-white/70" : "text-gray-400"}`}
                                        />
                                      )}
                                      <div className="flex-1 min-w-0">
                                        <p
                                          className={`text-xs truncate ${isPatient ? "text-white" : "text-gray-700 dark:text-zinc-300"}`}
                                          style={{ fontWeight: 500 }}
                                        >
                                          {msg.attachment.name}
                                        </p>
                                        <p
                                          className={`text-[0.625rem] ${isPatient ? "text-white/60" : "text-gray-400"}`}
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
                                          className={`flex-shrink-0 ${isPatient ? "text-white/50 hover:text-white/80" : "text-gray-400 hover:text-gray-600 dark:hover:text-zinc-200"}`}
                                          title="Download image"
                                          aria-label={`Download ${msg.attachment.name}`}
                                        >
                                          <Download className="w-3 h-3" />
                                        </a>
                                      ) : (
                                        <Download
                                          className={`w-3 h-3 flex-shrink-0 ${isPatient ? "text-white/50" : "text-gray-400"}`}
                                        />
                                      )}
                                    </div>
                                  )}
                                  <p className="text-[0.8125rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                                    {msg.text}
                                  </p>
                                </div>
                                <div
                                  className={`flex items-center gap-1 mt-0.5 ${isPatient ? "mr-1" : "ml-1"}`}
                                >
                                  <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500">
                                    {msg.time}
                                  </span>
                                  {isPatient && getStatusIcon(msg.status)}
                                </div>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    ))}

                    {/* Typing indicator */}
                    {activeConvo.typing && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="flex gap-2 mb-3"
                      >
                        <Avatar className="w-6 h-6 mt-1 flex-shrink-0">
                          {activeConvo.doctorAvatarUrl ? (
                            <AvatarImage
                              src={activeConvo.doctorAvatarUrl}
                              className="object-cover"
                            />
                          ) : null}
                          <AvatarFallback className="bg-[var(--brand-primary)] text-[0.5625rem] text-white">
                            {activeConvo.doctorAvatar}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex flex-col items-start">
                          <span
                            className="text-[0.5625rem] text-gray-500 dark:text-zinc-500 mb-0.5 ml-1"
                            style={{ fontWeight: 500 }}
                          >
                            {activeConvo.doctorName}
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
                      </motion.div>
                    )}

                  </div>

                  {/* Info Panel */}
                  <AnimatePresence>
                    {showInfo && (
                      <motion.div
                        initial={{ width: 0, opacity: 0 }}
                        animate={{ width: 260, opacity: 1 }}
                        exit={{ width: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="hidden lg:block shrink-0 border-l border-gray-100 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-y-auto overflow-x-hidden"
                      >
                        <div className="w-[260px] p-4 space-y-4">
                          <div className="flex items-center justify-between">
                            <span
                              className="text-xs text-gray-900 dark:text-white"
                              style={{ fontWeight: 600 }}
                            >
                              Info
                            </span>
                            <button
                              className="text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300"
                              onClick={() => setShowInfo(false)}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="text-center">
                            <Avatar className="w-14 h-14 mx-auto mb-2">
                              {activeConvo.doctorAvatarUrl ? (
                                <AvatarImage
                                  src={activeConvo.doctorAvatarUrl}
                                  className="object-cover"
                                />
                              ) : null}
                              <AvatarFallback
                                className="text-white text-sm"
                                style={{
                                  backgroundColor:
                                    activeConvo.id === "conv-6"
                                      ? "#059669"
                                      : "var(--brand-primary)",
                                  fontWeight: 600,
                                }}
                              >
                                {activeConvo.doctorAvatar}
                              </AvatarFallback>
                            </Avatar>
                            <p
                              className="text-sm text-gray-900 dark:text-white"
                              style={{ fontWeight: 600 }}
                            >
                              {activeConvo.doctorName}
                            </p>
                            <p className="text-[0.6875rem] text-gray-500">
                              {activeConvo.department}
                            </p>
                            <p className="text-[0.6875rem] text-gray-400">
                              {activeConvo.clinicName}
                            </p>
                          </div>

                          {activeConvo.id !== "conv-6" && (
                            <>
                              <div className="flex gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="flex-1 h-8 text-[0.6875rem] rounded-lg"
                                  onClick={() =>
                                    router.push(patientPortalRoutes.book)
                                  }
                                >
                                  <CalendarIcon className="w-3 h-3 mr-1" /> Book
                                </Button>
                              </div>

                              <div>
                                <p
                                  className="text-[0.625rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider mb-2"
                                  style={{ fontWeight: 600 }}
                                >
                                  Shared Files
                                </p>
                                <div className="space-y-1.5">
                                  {activeConvo.messages
                                    .filter((m) => m.attachment)
                                    .map((m) => (
                                      <div
                                        key={m.id}
                                        className="flex items-center gap-2 p-2 bg-gray-50 dark:bg-zinc-800/50 rounded-lg"
                                      >
                                        {m.attachment?.type === "file" ? (
                                          <FileText className="w-4 h-4 shrink-0 text-[var(--brand-primary)]" />
                                        ) : (
                                          <ImageIcon className="w-4 h-4 shrink-0 text-[var(--brand-primary)]" />
                                        )}
                                        <div className="min-w-0 flex-1">
                                          <p
                                            className="text-[0.6875rem] text-gray-800 dark:text-zinc-200 [overflow-wrap:anywhere]"
                                            style={{ fontWeight: 500 }}
                                          >
                                            {m.attachment?.name}
                                          </p>
                                          <p className="text-[0.5625rem] text-gray-400">
                                            {m.attachment?.size}
                                          </p>
                                        </div>
                                      </div>
                                    ))}
                                  {activeConvo.messages.filter(
                                    (m) => m.attachment,
                                  ).length === 0 && (
                                    <p className="text-[0.6875rem] text-gray-400 py-2">
                                      No shared files
                                    </p>
                                  )}
                                </div>
                              </div>
                            </>
                          )}

                          <div>
                            <p
                              className="text-[0.625rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider mb-2"
                              style={{ fontWeight: 600 }}
                            >
                              Your Info
                            </p>
                            <div className="space-y-1.5 text-[0.6875rem]">
                              <div className="flex justify-between gap-3">
                                <span className="shrink-0 text-gray-400">
                                  Patient ID
                                </span>
                                <span
                                  className="min-w-0 text-right text-gray-800 dark:text-zinc-200 [overflow-wrap:anywhere]"
                                  style={{ fontWeight: 500 }}
                                >
                                  {patient.patientNumber}
                                </span>
                              </div>
                              <div className="flex justify-between gap-3">
                                <span className="shrink-0 text-gray-400">
                                  Blood Group
                                </span>
                                <span
                                  className="min-w-0 text-right text-gray-800 dark:text-zinc-200 [overflow-wrap:anywhere]"
                                  style={{ fontWeight: 500 }}
                                >
                                  {patient.bloodGroup}
                                </span>
                              </div>
                              <div className="flex justify-between gap-3">
                                <span className="shrink-0 text-gray-400">Allergies</span>
                                <span
                                  className="min-w-0 text-right text-gray-800 dark:text-zinc-200 [overflow-wrap:anywhere]"
                                  style={{ fontWeight: 500 }}
                                >
                                  {patient.allergies.join(", ")}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Message Input */}
                <div className="px-4 py-3 border-t border-gray-100 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                  <input
                    ref={fileInputRef}
                    type="file"
                    className="hidden"
                    accept="image/*"
                    onChange={(event) => void handleImageAttach(event)}
                  />
                  {pendingImage && (
                    <div className="mb-2 inline-flex max-w-full items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 p-1.5 dark:border-zinc-800 dark:bg-zinc-900">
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
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors shrink-0"
                      onClick={() => fileInputRef.current?.click()}
                      title="Attach image"
                    >
                      <ImageIcon className="w-4 h-4" />
                    </button>
                    <div className="flex-1 relative">
                      <input
                        ref={inputRef}
                        type="text"
                        placeholder="Type a message..."
                        className="w-full h-9 rounded-full bg-gray-100 dark:bg-zinc-800/60 border border-gray-200 dark:border-zinc-700 px-4 text-[0.8125rem] text-gray-800 dark:text-zinc-200 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/30 focus:border-[var(--brand-primary)]/40 transition-shadow"
                        value={messageInput}
                        onChange={(e) =>
                          handleMessageInputChange(e.target.value)
                        }
                        onKeyDown={handleKeyDown}
                      />
                    </div>
                    {messageInput.trim() || pendingImage ? (
                      <Button
                        size="sm"
                        className="bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white h-9 w-9 rounded-full p-0 shrink-0 shadow-lg shadow-[var(--brand-primary)]/20"
                        onClick={sendMessage}
                      >
                        <Send className="w-4 h-4" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
    </PortalDesktopShell>
  );
}
