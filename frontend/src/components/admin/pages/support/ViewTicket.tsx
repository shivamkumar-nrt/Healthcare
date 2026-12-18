"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Send,
  Paperclip,
  RefreshCw,
  X,
  Headphones,
  User,
  FileText,
  Image as ImageIcon,
  Download,
  File,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import {
  createSupportTicketSocket,
  supportRequesterOriginLabel,
  supportTicketsService,
  type SupportTicketAttachment,
  type SupportTicketDetail,
  type SupportTicketMessage,
} from "@/services/support-tickets.service";
import { usersService, type UserListEntity } from "@/services/users.service";

const priorityOptions = ["low", "medium", "high", "urgent"] as const;
const statusOptions = ["open", "in_progress", "resolved", "closed"] as const;

const priorityConfig = {
  low: {
    label: "Low",
    className: "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
  medium: {
    label: "Medium",
    className:
      "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  },
  high: {
    label: "High",
    className: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
  },
  urgent: {
    label: "Urgent",
    className: "bg-red-600 text-white dark:bg-red-500",
  },
};

const statusConfig = {
  open: {
    label: "Open",
    className:
      "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  },
  in_progress: {
    label: "In Progress",
    className:
      "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  },
  resolved: {
    label: "Resolved",
    className:
      "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  },
  closed: {
    label: "Closed",
    className: "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
};

function userLabel(user: UserListEntity): string {
  const firstName = user.profile?.firstName || "";
  const lastName = user.profile?.lastName || "";
  const fullName = `${firstName} ${lastName}`.trim();
  return fullName || user.email;
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentType(fileName: string, mimeType = "") {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType === "application/pdf" || fileName.endsWith(".pdf")) return "pdf";
  if (
    fileName.endsWith(".docx") ||
    fileName.endsWith(".xlsx") ||
    fileName.endsWith(".csv")
  ) {
    return "doc";
  }
  return "file";
}

function getAttachmentIcon(type: ReturnType<typeof getAttachmentType>) {
  if (type === "image") return ImageIcon;
  if (type === "pdf" || type === "doc") return FileText;
  return File;
}

function getAttachmentColor(type: ReturnType<typeof getAttachmentType>) {
  switch (type) {
    case "image":
      return { color: "#8b5cf6", bg: "rgba(139,92,246,0.10)" };
    case "pdf":
      return { color: "#ef4444", bg: "rgba(239,68,68,0.10)" };
    case "doc":
      return { color: "#3b82f6", bg: "rgba(59,130,246,0.10)" };
    default:
      return { color: "#6b7280", bg: "rgba(107,114,128,0.10)" };
  }
}

type SupportTicketSocketPayload =
  | { type: "connected" }
  | { type: "subscribed"; ticketId: string }
  | {
      type: "ticket.message.created";
      ticketId: string;
      message: SupportTicketMessage;
    }
  | {
      type: "ticket.updated";
      ticketId: string;
      ticket: Partial<SupportTicketDetail>;
    };

function parseSupportTicketSocketPayload(
  data: unknown,
): SupportTicketSocketPayload | null {
  if (typeof data !== "string") {
    return null;
  }

  try {
    const value = JSON.parse(data) as Partial<SupportTicketSocketPayload>;
    if (
      value.type === "connected" ||
      value.type === "subscribed" ||
      value.type === "ticket.message.created" ||
      value.type === "ticket.updated"
    ) {
      return value as SupportTicketSocketPayload;
    }
  } catch {
    return null;
  }

  return null;
}

function isAdminAuthoredMessage(
  message: SupportTicketMessage,
  currentUserId?: string | null,
): boolean {
  if (currentUserId && message.authorUserId === currentUserId) {
    return true;
  }

  return message.authorName?.trim().toUpperCase() === "ADMIN";
}

export function ViewTicket() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can, user } = useAuth();
  const canSupportTicketUpdate = can("support_ticket", ["update", "edit"]);

  const [ticket, setTicket] = useState<SupportTicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [replyMessage, setReplyMessage] = useState("");
  const [isInternal, setIsInternal] = useState(false);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [savingTicket, setSavingTicket] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [assignees, setAssignees] = useState<UserListEntity[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const socketSubscribedRef = useRef(false);
  const reconnectTimeoutRef = useRef<number | null>(null);

  const loadTicket = useCallback(async () => {
    if (!id) {
      return;
    }

    try {
      setLoading(true);
      const [detail, userList] = await Promise.all([
        supportTicketsService.getAdminTicketById(id),
        usersService.getUsers({}, { page: 1, pageSize: 100 }),
      ]);

      setTicket(detail);
      setAssignees(userList.data);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load ticket",
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  const refreshTicket = useCallback(async () => {
    if (!id) {
      return;
    }

    try {
      const detail = await supportTicketsService.getAdminTicketById(id);
      setTicket(detail);
    } catch {
      // Background refresh must not hide the currently visible conversation.
    }
  }, [id]);

  useEffect(() => {
    void loadTicket();
  }, [loadTicket]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [ticket?.messages.length]);

  useEffect(() => {
    if (!id) {
      return;
    }

    let closedByEffect = false;

    const connect = () => {
      const socket = createSupportTicketSocket();
      socketRef.current = socket;

      socket.addEventListener("open", () => {
        socket.send(JSON.stringify({ type: "subscribe", ticketId: id }));
      });

      socket.addEventListener("message", (event) => {
        const payload = parseSupportTicketSocketPayload(event.data);
        if (!payload || ("ticketId" in payload && payload.ticketId !== id)) {
          return;
        }

        if (payload.type === "subscribed") {
          socketSubscribedRef.current = true;
          return;
        }

        if (payload.type === "ticket.message.created") {
          setTicket((prev) => {
            if (
              !prev ||
              prev.messages.some((message) => message.id === payload.message.id)
            ) {
              return prev;
            }
            return { ...prev, messages: [...prev.messages, payload.message] };
          });
          return;
        }

        if (payload.type === "ticket.updated") {
          setTicket((prev) => (prev ? { ...prev, ...payload.ticket } : prev));
        }
      });

      socket.addEventListener("close", () => {
        if (socketRef.current === socket) {
          socketRef.current = null;
        }
        socketSubscribedRef.current = false;
        if (!closedByEffect) {
          reconnectTimeoutRef.current = window.setTimeout(connect, 3000);
        }
      });

      socket.addEventListener("error", () => {
        socket.close();
      });
    };

    connect();

    return () => {
      closedByEffect = true;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [id]);

  useEffect(() => {
    if (!id) {
      return;
    }

    const intervalId = window.setInterval(() => {
      if (
        socketRef.current?.readyState !== WebSocket.OPEN ||
        !socketSubscribedRef.current
      ) {
        void refreshTicket();
      }
    }, 5000);

    return () => window.clearInterval(intervalId);
  }, [id, refreshTicket]);

  const assignedLabel = useMemo(() => {
    if (!ticket?.assignedToUserId) {
      return "Unassigned";
    }

    const matched = assignees.find(
      (user) => user.id === ticket.assignedToUserId,
    );
    return matched ? userLabel(matched) : ticket.assignedToEmail || "Assigned";
  }, [assignees, ticket]);

  const updateTicket = async (payload: {
    status?: "open" | "in_progress" | "resolved" | "closed";
    priority?: "low" | "medium" | "high" | "urgent";
    assignedToUserId?: string | null;
  }) => {
    if (!id) {
      return;
    }

    try {
      setSavingTicket(true);
      const updated = await supportTicketsService.updateAdminTicket(
        id,
        payload,
      );
      setTicket((prev) => (prev ? { ...prev, ...updated } : prev));
      toast.success("Ticket updated");
      await loadTicket();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update ticket",
      );
    } finally {
      setSavingTicket(false);
    }
  };

  const sendReply = async () => {
    if (!id || !replyMessage.trim()) {
      return;
    }

    try {
      setSendingReply(true);
      const updated = await supportTicketsService.createAdminMessage(id, {
        message: replyMessage.trim(),
        isInternal,
        attachments,
      });
      setTicket(updated);
      setReplyMessage("");
      setIsInternal(false);
      setAttachments([]);
      toast.success("Message sent");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to send message",
      );
    } finally {
      setSendingReply(false);
    }
  };

  const handleReplyKeyDown = (
    event: React.KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendReply();
    }
  };

  const openAttachment = (attachment: SupportTicketAttachment) => {
    window.open(attachment.fileUrl, "_blank", "noopener,noreferrer");
  };

  if (loading || !ticket) {
    return (
      <div className="px-4 py-4 text-sm text-gray-600 dark:text-zinc-400">
        Loading ticket details...
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={ticket.ticketNumber}
        breadcrumbs={[
          { label: "Support" },
          {
            label: "Tickets",
            onClick: () => router.push("/support/tickets"),
          },
          { label: ticket.ticketNumber },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadTicket(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh",
            disabled: loading,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="grid lg:grid-cols-[1fr_320px] gap-4">
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
            <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
                {ticket.subject}
              </h2>
              <p className="text-sm text-gray-600 dark:text-zinc-400">
                {ticket.description}
              </p>
            </div>

            <Tabs defaultValue="messages" className="w-full">
              <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] flex-shrink-0">
                <TabsTrigger
                  value="messages"
                  className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
                >
                  Messages
                </TabsTrigger>
                <TabsTrigger
                  value="details"
                  className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
                >
                  Details
                </TabsTrigger>
                <TabsTrigger
                  value="activity"
                  className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:last:border-r-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
                >
                  Activity
                </TabsTrigger>
              </TabsList>

              <TabsContent value="messages" className="mt-0 p-0">
                <div className="px-4 md:px-6 py-4 md:py-6">
                  <div className="max-h-[500px] overflow-y-auto space-y-4 rounded-lg bg-gray-50 px-3 py-4 dark:bg-zinc-950">
                    {ticket.messages.map((message) => {
                      const isCurrentUser = isAdminAuthoredMessage(
                        message,
                        user?.id,
                      );
                      const authorLabel =
                        message.authorName ||
                        message.authorEmail ||
                        (isCurrentUser ? "You" : "Support");

                      return (
                        <div
                          key={message.id}
                          className={`flex ${isCurrentUser ? "justify-end" : "justify-start"}`}
                        >
                          <div className="max-w-[84%] md:max-w-[70%]">
                            <div
                              className={`flex items-center gap-2 mb-1 ${
                                isCurrentUser ? "justify-end" : ""
                              }`}
                            >
                              {!isCurrentUser && (
                                <span className="w-5 h-5 rounded-full flex items-center justify-center bg-[var(--brand-primary)]/10">
                                  <Headphones className="w-3 h-3 text-[var(--brand-primary)]" />
                                </span>
                              )}
                              <span className="text-[0.6875rem] font-medium text-gray-500 dark:text-zinc-400">
                                {authorLabel}
                              </span>
                              {message.isInternal && (
                                <Badge
                                  variant="secondary"
                                  className="h-5 bg-yellow-100 px-1.5 text-[0.625rem] text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                                >
                                  Internal
                                </Badge>
                              )}
                              <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                {formatDateTime(message.createdAt)}
                              </span>
                              {isCurrentUser && (
                                <span className="w-5 h-5 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center">
                                  <User className="w-3 h-3 text-gray-500 dark:text-zinc-400" />
                                </span>
                              )}
                            </div>

                            <div
                              className={`rounded-lg px-3.5 py-2.5 text-[0.8125rem] leading-relaxed whitespace-pre-wrap ${
                                message.isInternal
                                  ? "border border-yellow-200 bg-yellow-50 text-gray-900 dark:border-yellow-900/30 dark:bg-yellow-900/10 dark:text-zinc-100"
                                  : isCurrentUser
                                    ? "border border-[var(--brand-primary)]/20 bg-[var(--brand-primary)]/10 text-gray-900 dark:text-white"
                                    : "border border-gray-100 bg-white text-gray-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                              }`}
                            >
                              {message.message}
                              {message.attachments.length > 0 && (
                                <div
                                  className={`mt-2.5 space-y-1.5 ${
                                    message.message ? "border-t pt-2.5" : ""
                                  } ${
                                    isCurrentUser
                                      ? "border-[var(--brand-primary)]/15"
                                      : "border-gray-200 dark:border-zinc-700"
                                  }`}
                                >
                                  {message.attachments.map((attachment) => {
                                    const type = getAttachmentType(
                                      attachment.fileName,
                                      attachment.mimeType,
                                    );
                                    const AttachmentIcon =
                                      getAttachmentIcon(type);
                                    const color = getAttachmentColor(type);

                                    return (
                                      <button
                                        key={attachment.id}
                                        type="button"
                                        className="group flex w-full items-center gap-2 rounded-md border border-gray-100 bg-white/70 px-2.5 py-1.5 text-left transition-colors hover:bg-white dark:border-zinc-700 dark:bg-zinc-800/70 dark:hover:bg-zinc-800"
                                        onClick={() =>
                                          openAttachment(attachment)
                                        }
                                      >
                                        <span
                                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded"
                                          style={{ backgroundColor: color.bg }}
                                        >
                                          <AttachmentIcon
                                            className="h-3.5 w-3.5"
                                            style={{ color: color.color }}
                                          />
                                        </span>
                                        <span className="min-w-0 flex-1">
                                          <span className="block truncate text-[0.75rem] font-medium text-gray-700 dark:text-zinc-300">
                                            {attachment.fileName}
                                          </span>
                                          <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                            {formatSize(attachment.size)}
                                          </span>
                                        </span>
                                        <Download className="h-3.5 w-3.5 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover:opacity-100 dark:text-zinc-500" />
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>

                  <div className="mt-6 border-t border-gray-200 dark:border-zinc-800 pt-4">
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Reply to Ticket
                    </Label>
                    <Textarea
                      placeholder="Type your message... (Enter to send, Shift+Enter for new line)"
                      value={replyMessage}
                      onChange={(event) => setReplyMessage(event.target.value)}
                      onKeyDown={handleReplyKeyDown}
                      className="min-h-[120px] mb-3"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-4">
                        <label className="inline-flex items-center">
                          <input
                            type="file"
                            multiple
                            className="hidden"
                            onChange={(event) => {
                              const files = Array.from(
                                event.target.files || [],
                              );
                              if (files.length > 0) {
                                setAttachments((prev) => [...prev, ...files]);
                              }
                              event.target.value = "";
                            }}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            asChild
                          >
                            <span>
                              <Paperclip className="w-4 h-4 mr-2" />
                              Attach File
                            </span>
                          </Button>
                        </label>
                        <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={isInternal}
                            onChange={(event) =>
                              setIsInternal(event.target.checked)
                            }
                            className="rounded border-gray-300 dark:border-zinc-700"
                          />
                          Internal note
                        </label>
                      </div>
                      <Button
                        onClick={() => void sendReply()}
                        disabled={
                          !canSupportTicketUpdate ||
                          !replyMessage.trim() ||
                          sendingReply
                        }
                      >
                        <Send className="w-4 h-4 mr-2" />
                        {sendingReply ? "Sending..." : "Send Message"}
                      </Button>
                    </div>
                    {attachments.length > 0 && (
                      <div className="mt-2 space-y-2">
                        <p className="text-xs text-gray-500 dark:text-zinc-500">
                          {attachments.length} attachment(s) selected
                        </p>
                        <div className="space-y-1">
                          {attachments.map((file, index) => (
                            <div
                              key={`${file.name}-${index}`}
                              className="flex items-center justify-between text-xs rounded border border-gray-200 dark:border-zinc-800 px-2 py-1"
                            >
                              <span className="truncate pr-2">{file.name}</span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6"
                                onClick={() =>
                                  setAttachments((prev) =>
                                    prev.filter(
                                      (_, itemIndex) => itemIndex !== index,
                                    ),
                                  )
                                }
                              >
                                <X className="w-3 h-3" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="details" className="mt-0 p-0">
                <div className="px-4 md:px-6 py-4 md:py-6">
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">
                        Ticket Information
                      </h3>
                      <div className="grid md:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs text-gray-600 dark:text-zinc-400">
                            Ticket ID
                          </Label>
                          <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                            {ticket.ticketNumber}
                          </p>
                        </div>
                        <div>
                          <Label className="text-xs text-gray-600 dark:text-zinc-400">
                            Category
                          </Label>
                          <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                            {ticket.category}
                          </p>
                        </div>
                        <div>
                          <Label className="text-xs text-gray-600 dark:text-zinc-400">
                            Created At
                          </Label>
                          <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                            {new Date(ticket.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <div>
                          <Label className="text-xs text-gray-600 dark:text-zinc-400">
                            Last Updated
                          </Label>
                          <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                            {new Date(ticket.updatedAt).toLocaleString()}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-gray-200 dark:border-zinc-800 pt-6">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">
                        Requester Information
                      </h3>
                      <div className="grid md:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs text-gray-600 dark:text-zinc-400">
                            Requester
                          </Label>
                          <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                            {ticket.requesterName || "-"}
                          </p>
                          {ticket.requesterType === "patient" && (
                            <p className="text-xs font-medium text-[var(--brand-primary)] mt-0.5">
                              {supportRequesterOriginLabel(ticket)}
                            </p>
                          )}
                        </div>
                        <div>
                          <Label className="text-xs text-gray-600 dark:text-zinc-400">
                            Email
                          </Label>
                          <p className="text-sm font-medium text-gray-900 dark:text-white mt-1">
                            {ticket.requesterEmail || "-"}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="activity" className="mt-0 p-0">
                <div className="px-4 md:px-6 py-4 md:py-6">
                  <div className="space-y-4">
                    {ticket.events.map((item, index) => (
                      <div key={item.id} className="flex gap-4 relative">
                        {index !== ticket.events.length - 1 && (
                          <div className="absolute left-2 top-8 bottom-0 w-px bg-gray-200 dark:bg-zinc-800" />
                        )}
                        <div className="w-4 h-4 rounded-full bg-[var(--brand-primary)] mt-1 relative z-10" />
                        <div className="flex-1 pb-4">
                          <p className="text-sm text-gray-900 dark:text-white">
                            {item.eventType}
                          </p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-xs text-gray-600 dark:text-zinc-400">
                              by {item.actorName || "System"}
                            </span>
                            <span className="text-xs text-gray-400 dark:text-zinc-500">
                              •
                            </span>
                            <span className="text-xs text-gray-600 dark:text-zinc-400">
                              {new Date(item.createdAt).toLocaleString()}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </div>

          <div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
              <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Status
                </Label>
                <Select
                  value={ticket.status}
                  disabled={savingTicket || !canSupportTicketUpdate}
                  onValueChange={(value) =>
                    void updateTicket({
                      status: value as (typeof statusOptions)[number],
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statusOptions.map((status) => (
                      <SelectItem key={status} value={status}>
                        {statusConfig[status].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Priority
                </Label>
                <Select
                  value={ticket.priority}
                  disabled={savingTicket || !canSupportTicketUpdate}
                  onValueChange={(value) =>
                    void updateTicket({
                      priority: value as (typeof priorityOptions)[number],
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {priorityOptions.map((priority) => (
                      <SelectItem key={priority} value={priority}>
                        {priorityConfig[priority].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="px-4 py-4">
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Assigned To
                </Label>
                <Select
                  value={ticket.assignedToUserId || "unassigned"}
                  disabled={savingTicket || !canSupportTicketUpdate}
                  onValueChange={(value) =>
                    void updateTicket({
                      assignedToUserId: value === "unassigned" ? null : value,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                    {assignees.map((user) => (
                      <SelectItem key={user.id} value={user.id}>
                        {userLabel(user)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-gray-500 dark:text-zinc-500 mt-2">
                  Current: {assignedLabel}
                </p>
              </div>
            </div>

            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black mt-4 p-4">
              <h3 className="text-xs font-semibold text-gray-900 dark:text-white mb-3">
                Ticket Statistics
              </h3>
              <div className="space-y-3">
                <div>
                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                    Messages
                  </span>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    {ticket.messages.length}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                    Status
                  </span>
                  <p className="text-sm font-medium text-gray-900 dark:text-white">
                    {statusConfig[ticket.status].label}
                  </p>
                </div>
                {savingTicket && (
                  <p className="text-xs text-gray-500 dark:text-zinc-500">
                    Updating ticket...
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
