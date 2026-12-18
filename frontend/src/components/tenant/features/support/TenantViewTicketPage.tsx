"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  Send,
  ArrowLeft,
  Clock,
  CheckCircle2,
  AlertCircle,
  Headphones,
  User,
  Paperclip,
  FileText,
  Image as ImageIcon,
  X,
  Download,
  File,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import {
  createSupportTicketSocket,
  supportTicketsService,
  type SupportTicketAttachment,
  type SupportTicketDetail,
  type SupportTicketMessage,
} from "@/services/support-tickets.service";

type PendingFile = {
  name: string;
  size: string;
  type: "image" | "pdf" | "doc" | "file";
  file: globalThis.File;
};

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

const statusConfig: Record<
  string,
  { label: string; color: string; bg: string; icon: any }
> = {
  open: {
    label: "Open",
    color: "#3b82f6",
    bg: "rgba(59,130,246,0.12)",
    icon: AlertCircle,
  },
  in_progress: {
    label: "In Progress",
    color: "#f59e0b",
    bg: "rgba(245,158,11,0.12)",
    icon: Clock,
  },
  resolved: {
    label: "Resolved",
    color: "#10b981",
    bg: "rgba(16,185,129,0.12)",
    icon: CheckCircle2,
  },
  closed: {
    label: "Closed",
    color: "#6b7280",
    bg: "rgba(107,114,128,0.12)",
    icon: CheckCircle2,
  },
};

const priorityConfig: Record<
  string,
  { label: string; color: string; bg: string }
> = {
  low: { label: "Low", color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  medium: { label: "Medium", color: "#3b82f6", bg: "rgba(59,130,246,0.12)" },
  high: { label: "High", color: "#f97316", bg: "rgba(249,115,22,0.12)" },
  urgent: { label: "Urgent", color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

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

function getAttachmentType(
  fileName: string,
  mimeType = "",
): PendingFile["type"] {
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType === "application/pdf" || fileName.endsWith(".pdf")) return "pdf";
  if (
    fileName.endsWith(".docx") ||
    fileName.endsWith(".xlsx") ||
    fileName.endsWith(".csv")
  )
    return "doc";
  return "file";
}

function getAttachmentIcon(type: PendingFile["type"]) {
  if (type === "image") return ImageIcon;
  if (type === "pdf" || type === "doc") return FileText;
  return File;
}

function getAttachmentColor(type: PendingFile["type"]) {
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

function isTenantAuthoredMessage(
  message: SupportTicketMessage,
  ticket: SupportTicketDetail,
): boolean {
  const normalizedAuthor = message.authorName?.trim().toUpperCase();
  if (normalizedAuthor === "ADMIN") {
    return false;
  }
  if (normalizedAuthor === "TENANT") {
    return true;
  }

  return Boolean(
    ticket.requesterUserId && message.authorUserId === ticket.requesterUserId,
  );
}

export function TenantViewTicketPage() {
  const params = useParams<{ id?: string }>();
  const id = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canCreateTicket = can("support_ticket", "create");
  const canReplyToTicket = can("support_ticket", "update");

  const [ticket, setTicket] = useState<SupportTicketDetail | null>(null);
  const [newMessage, setNewMessage] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<PendingFile[]>([]);
  const [isSending, setIsSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const socketSubscribedRef = useRef(false);
  const reconnectTimeoutRef = useRef<number | null>(null);

  const refreshTicket = async () => {
    if (!id) return;
    try {
      const updated = await supportTicketsService.getTicketById(id);
      setTicket(updated);
    } catch {
      // Keep the current conversation visible when background refresh fails.
    }
  };

  useEffect(() => {
    if (!id) return;
    refreshTicket().catch((error) =>
      toast.error(error.message || "Unable to load ticket"),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [ticket?.messages.length]);

  useEffect(() => {
    if (!id) return;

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
    if (!id) return;

    const intervalId = window.setInterval(() => {
      if (
        socketRef.current?.readyState !== WebSocket.OPEN ||
        !socketSubscribedRef.current
      ) {
        void refreshTicket();
      }
    }, 5000);

    return () => window.clearInterval(intervalId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const handleSend = async () => {
    if (!id || (!newMessage.trim() && attachedFiles.length === 0)) return;
    setIsSending(true);
    try {
      const updated = await supportTicketsService.createMessage(id, {
        message: newMessage.trim(),
        attachments: attachedFiles.map((item) => item.file),
      });
      setTicket(updated);
      setNewMessage("");
      setAttachedFiles([]);
      toast.success("Support ticket reply sent");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to send reply",
      );
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const next: PendingFile[] = [];
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`${file.name} exceeds 10 MB limit`);
        continue;
      }
      const type = getAttachmentType(file.name, file.type);
      next.push({ name: file.name, size: formatSize(file.size), type, file });
    }
    setAttachedFiles((prev) => [...prev, ...next]);
    e.target.value = "";
  };

  const openAttachment = (attachment: SupportTicketAttachment) => {
    window.open(attachment.fileUrl, "_blank", "noopener,noreferrer");
  };

  if (!ticket) {
    return (
      <>
        <PageHeader
          title="Support Ticket"
          breadcrumbs={[{ label: "Support" }, { label: "Tickets" }]}
          actions={[
            {
              label: "Back to Tickets",
              icon: ArrowLeft,
              onClick: () => navigateTo("/support/tickets"),
              variant: "outline",
            },
          ]}
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
        <div className="px-4 py-8 text-sm text-gray-500 dark:text-zinc-400">
          Loading ticket...
        </div>
      </>
    );
  }

  const isClosed = ticket.status === "closed" || ticket.status === "resolved";
  const st = statusConfig[ticket.status] ?? statusConfig.open;
  const pr = priorityConfig[ticket.priority] ?? priorityConfig.medium;
  const StatusIcon = st.icon;

  return (
    <>
      <PageHeader
        title={ticket.ticketNumber}
        breadcrumbs={[
          { label: "Support", onClick: () => navigateTo("/support/tickets") },
          { label: "Tickets", onClick: () => navigateTo("/support/tickets") },
          { label: ticket.ticketNumber },
        ]}
        actions={[
          {
            label: "Back to Tickets",
            icon: ArrowLeft,
            onClick: () => navigateTo("/support/tickets"),
            variant: "outline",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-4 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <h2
                  className="text-sm text-gray-900 dark:text-white mb-2"
                  style={{ fontWeight: 600 }}
                >
                  {ticket.subject}
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    className="text-[0.6875rem] border-0 px-2 gap-1"
                    style={{
                      backgroundColor: st.bg,
                      color: st.color,
                      fontWeight: 500,
                    }}
                  >
                    <StatusIcon className="w-3 h-3" />
                    {st.label}
                  </Badge>
                  <Badge
                    className="text-[0.6875rem] border-0 px-2"
                    style={{
                      backgroundColor: pr.bg,
                      color: pr.color,
                      fontWeight: 500,
                    }}
                  >
                    {pr.label} Priority
                  </Badge>
                  <span
                    className="text-[0.625rem] text-gray-400 dark:text-zinc-500 px-1.5 py-0.5 rounded bg-gray-100 dark:bg-zinc-800"
                    style={{ fontWeight: 500 }}
                  >
                    {ticket.category}
                  </span>
                </div>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                  Created {formatDateTime(ticket.createdAt)}
                </p>
                <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                  Updated {formatDateTime(ticket.updatedAt)}
                </p>
              </div>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 space-y-4 max-h-[500px] overflow-y-auto">
            {ticket.messages.map((msg) => {
              const isTenant = isTenantAuthoredMessage(msg, ticket);
              return (
                <div
                  key={msg.id}
                  className={`flex ${isTenant ? "justify-end" : "justify-start"}`}
                >
                  <div className="max-w-[80%] md:max-w-[70%]">
                    <div
                      className={`flex items-center gap-2 mb-1 ${isTenant ? "justify-end" : ""}`}
                    >
                      {!isTenant && (
                        <span
                          className="w-5 h-5 rounded-full flex items-center justify-center"
                          style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 10%, transparent)" }}
                        >
                          <Headphones className="w-3 h-3 text-[var(--brand-primary)]" />
                        </span>
                      )}
                      <span
                        className="text-[0.6875rem] text-gray-500 dark:text-zinc-400"
                        style={{ fontWeight: 500 }}
                      >
                        {msg.authorName || (isTenant ? "You" : "Support")}
                      </span>
                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        {formatDateTime(msg.createdAt)}
                      </span>
                      {isTenant && (
                        <span className="w-5 h-5 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center">
                          <User className="w-3 h-3 text-gray-500 dark:text-zinc-400" />
                        </span>
                      )}
                    </div>
                    <div
                      className={`rounded-lg px-3.5 py-2.5 text-[0.8125rem] leading-relaxed whitespace-pre-wrap ${
                        isTenant
                          ? "bg-[var(--brand-primary)]/10 text-gray-900 dark:text-white border border-[var(--brand-primary)]/20"
                          : "bg-gray-50 dark:bg-zinc-900 text-gray-800 dark:text-zinc-200 border border-gray-100 dark:border-zinc-800"
                      }`}
                    >
                      {msg.message}
                      {msg.attachments.length > 0 && (
                        <div
                          className={`mt-2.5 ${msg.message ? "pt-2.5 border-t" : ""} ${isTenant ? "border-[var(--brand-primary)]/15" : "border-gray-200 dark:border-zinc-700"} space-y-1.5`}
                        >
                          {msg.attachments.map((att) => {
                            const type = getAttachmentType(
                              att.fileName,
                              att.mimeType,
                            );
                            const AttIcon = getAttachmentIcon(type);
                            const attColor = getAttachmentColor(type);
                            return (
                              <button
                                key={att.id}
                                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-white/60 dark:bg-zinc-800/60 border border-gray-100 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 transition-colors group"
                                onClick={() => openAttachment(att)}
                              >
                                <span
                                  className="w-6 h-6 rounded flex items-center justify-center shrink-0"
                                  style={{ backgroundColor: attColor.bg }}
                                >
                                  <AttIcon
                                    className="w-3.5 h-3.5"
                                    style={{ color: attColor.color }}
                                  />
                                </span>
                                <div className="flex-1 min-w-0 text-left">
                                  <p
                                    className="text-[0.75rem] text-gray-700 dark:text-zinc-300 truncate"
                                    style={{ fontWeight: 500 }}
                                  >
                                    {att.fileName}
                                  </p>
                                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                    {formatSize(att.size)}
                                  </p>
                                </div>
                                <Download className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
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

          <div className="px-4 md:px-6 py-4 border-t border-gray-200 dark:border-zinc-800">
            {isClosed ? (
              <div className="text-center py-3">
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  This ticket has been {ticket.status}.
                  {canCreateTicket && (
                    <>
                      {" "}If you need further help,{" "}
                      <button
                        className="text-[var(--brand-primary)] hover:underline"
                        onClick={() => navigateTo("/support/tickets/create")}
                      >
                        create a new ticket
                      </button>
                      .
                    </>
                  )}
                </p>
              </div>
            ) : !canReplyToTicket ? null : (
              <div className="space-y-3">
                {attachedFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {attachedFiles.map((f, idx) => {
                      const AttIcon = getAttachmentIcon(f.type);
                      const attColor = getAttachmentColor(f.type);
                      return (
                        <div
                          key={`${f.name}-${idx}`}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700"
                        >
                          <span
                            className="w-5 h-5 rounded flex items-center justify-center shrink-0"
                            style={{ backgroundColor: attColor.bg }}
                          >
                            <AttIcon
                              className="w-3 h-3"
                              style={{ color: attColor.color }}
                            />
                          </span>
                          <div className="min-w-0">
                            <p
                              className="text-[0.6875rem] text-gray-700 dark:text-zinc-300 truncate max-w-[160px]"
                              style={{ fontWeight: 500 }}
                            >
                              {f.name}
                            </p>
                            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                              {f.size}
                            </p>
                          </div>
                          <button
                            onClick={() =>
                              setAttachedFiles((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                            className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-gray-200 dark:hover:bg-zinc-700 transition-colors shrink-0"
                          >
                            <X className="w-3 h-3 text-gray-400" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex gap-3">
                  <div className="flex-1 space-y-2">
                    <Textarea
                      value={newMessage}
                      onChange={(e) => setNewMessage(e.target.value)}
                      onKeyDown={handleKeyDown}
                      placeholder="Type your message... (Enter to send, Shift+Enter for new line)"
                      rows={3}
                      className="resize-none"
                    />
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        multiple
                        accept=".pdf,.doc,.docx,.xlsx,.csv,.png,.jpg,.jpeg,.gif,.webp,.txt"
                        onChange={handleFileSelect}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 gap-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400 hover:text-gray-700 dark:hover:text-zinc-300"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <Paperclip className="w-3.5 h-3.5" />
                        Attach File
                      </Button>
                      <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                        Max 10 MB per file
                      </span>
                    </div>
                  </div>
                  <Button
                    onClick={() => void handleSend()}
                    disabled={
                      isSending ||
                      (!newMessage.trim() && attachedFiles.length === 0)
                    }
                    className="self-start gap-1.5 mt-0"
                    style={{
                      backgroundColor: "var(--brand-primary)",
                      borderColor: "var(--brand-primary)",
                    }}
                  >
                    <Send className="w-4 h-4" />
                    Send
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
