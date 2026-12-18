"use client";

import { useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  Send,
  X,
  FileText,
  Image as ImageIcon,
  File,
  Upload,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { toast } from "sonner";
import { supportTicketsService } from "@/services/support-tickets.service";

type AttachedFile = {
  id: string;
  name: string;
  size: string;
  rawSize: number;
  type: "image" | "pdf" | "doc" | "file";
  file: globalThis.File;
};

const ticketSchema = z.object({
  subject: z.string().trim().min(10, "Subject must be at least 10 characters").max(200),
  category: z.enum(["technical", "billing", "general", "feature_request"]),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  relatedModule: z.string(),
  description: z.string().trim().min(20, "Please provide a detailed description"),
});

type TicketFormValues = z.infer<typeof ticketSchema>;

function classifyFile(file: globalThis.File): AttachedFile["type"] {
  if (file.type.startsWith("image/")) return "image";
  if (file.type === "application/pdf") return "pdf";
  if (
    file.type.includes("word") ||
    file.type.includes("spreadsheet") ||
    file.type.includes("excel") ||
    file.name.endsWith(".docx") ||
    file.name.endsWith(".xlsx") ||
    file.name.endsWith(".csv")
  ) {
    return "doc";
  }
  return "file";
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileIcon(type: AttachedFile["type"]) {
  if (type === "image") return ImageIcon;
  if (type === "pdf" || type === "doc") return FileText;
  return File;
}

function getFileIconColor(type: AttachedFile["type"]) {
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

const PRIORITY_OPTIONS = [
  { value: "low", label: "Low", color: "#6b7280" },
  { value: "medium", label: "Medium", color: "#3b82f6" },
  { value: "high", label: "High", color: "#f97316" },
  { value: "urgent", label: "Urgent", color: "#ef4444" },
] as const;

const CATEGORY_OPTIONS = [
  { value: "technical", label: "Technical Issue" },
  { value: "billing", label: "Billing & Subscription" },
  { value: "general", label: "General Inquiry" },
  { value: "feature_request", label: "Feature Request" },
] as const;

const MODULE_OPTIONS = [
  { value: "none", label: "Not module-specific" },
  { value: "appointments", label: "Appointments & Schedule" },
  { value: "patients", label: "Patient Records" },
  { value: "billing", label: "Billing & Invoicing" },
  { value: "pharmacy", label: "Pharmacy & Inventory" },
  { value: "lab", label: "Lab & Diagnostics" },
  { value: "reports", label: "Reports & Analytics" },
  { value: "communications", label: "Communications (SMS/Email)" },
  { value: "cms", label: "Website / CMS" },
  { value: "crm", label: "CRM & Leads" },
  { value: "users", label: "Users & Roles" },
  { value: "settings", label: "Settings & Configuration" },
  { value: "other", label: "Other" },
];

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_FILES = 5;

export function TenantCreateTicketPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const form = useForm<TicketFormValues>({
    resolver: zodResolver(ticketSchema),
    defaultValues: {
      subject: "",
      category: "general",
      priority: "medium",
      relatedModule: "none",
      description: "",
    },
  });

  const subject = useWatch({ control: form.control, name: "subject" });
  const totalAttachmentSize = attachedFiles.reduce((s, f) => s + f.rawSize, 0);

  const processFiles = (files: FileList | globalThis.File[]) => {
    const remaining = MAX_FILES - attachedFiles.length;
    if (remaining <= 0) {
      toast.error(`Maximum ${MAX_FILES} files allowed`);
      return;
    }
    const newFiles: AttachedFile[] = [];
    for (const file of Array.from(files).slice(0, remaining)) {
      if (file.size > MAX_FILE_SIZE) {
        toast.error(`${file.name} exceeds 10 MB limit`);
        continue;
      }
      if (attachedFiles.some((f) => f.name === file.name && f.rawSize === file.size)) {
        toast.error(`${file.name} is already attached`);
        continue;
      }
      newFiles.push({
        id: crypto.randomUUID(),
        name: file.name,
        size: formatSize(file.size),
        rawSize: file.size,
        type: classifyFile(file),
        file,
      });
    }
    setAttachedFiles((prev) => [...prev, ...newFiles]);
  };

  const handleSubmit = async (values: TicketFormValues) => {
    try {
      const description =
        values.relatedModule === "none"
          ? values.description
          : `[Module: ${values.relatedModule}]\n\n${values.description}`;
      const ticket = await supportTicketsService.createTicket({
        subject: values.subject,
        category: values.category,
        priority: values.priority,
        description,
        attachments: attachedFiles.map((item) => item.file),
      });
      toast.success(`Ticket ${ticket.ticketNumber} created successfully`);
      navigateTo(`/support/tickets/${ticket.id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to create ticket";
      form.setError("root", { message });
      toast.error(message);
    }
  };

  const removeFile = (id: string) =>
    setAttachedFiles((prev) => prev.filter((f) => f.id !== id));

  return (
    <>
      <PageHeader
        title="New Support Ticket"
        breadcrumbs={[
          { label: "Support", onClick: () => navigateTo("/support/tickets") },
          { label: "Tickets", onClick: () => navigateTo("/support/tickets") },
          { label: "New Ticket" },
        ]}
        actions={[
          { label: "Cancel", icon: X, onClick: () => navigateTo("/support/tickets"), variant: "outline" },
          { label: "Submit Ticket", icon: Send, onClick: form.handleSubmit(handleSubmit), variant: "primary" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <form
          onSubmit={form.handleSubmit(handleSubmit)}
          className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden"
        >
          <div className="px-4 md:px-6 py-4 md:py-5 border-b border-gray-200 dark:border-zinc-800 space-y-4">
            <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              Ticket Details
            </h3>

            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                Subject <span className="text-red-500">*</span>
              </Label>
              <Input
                {...form.register("subject")}
                placeholder="e.g. Unable to generate monthly revenue report"
                maxLength={200}
              />
              <div className="flex items-center justify-between mt-1">
                <p className="text-[0.625rem] text-red-500">
                  {form.formState.errors.subject?.message}
                </p>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{subject.length}/200</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Controller
                control={form.control}
                name="category"
                render={({ field }) => (
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Category <span className="text-red-500">*</span>
                    </Label>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                      <SelectContent>
                        {CATEGORY_OPTIONS.map((c) => (
                          <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              />
              <Controller
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Priority <span className="text-red-500">*</span>
                    </Label>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue placeholder="Select priority" />
                      </SelectTrigger>
                      <SelectContent>
                        {PRIORITY_OPTIONS.map((p) => (
                          <SelectItem key={p.value} value={p.value}>
                            <div className="flex items-center gap-2">
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                              <span>{p.label}</span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              />
              <Controller
                control={form.control}
                name="relatedModule"
                render={({ field }) => (
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Module
                    </Label>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue placeholder="Select module" />
                      </SelectTrigger>
                      <SelectContent>
                        {MODULE_OPTIONS.map((m) => (
                          <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              />
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-5 border-b border-gray-200 dark:border-zinc-800">
            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
              Description <span className="text-red-500">*</span>
            </Label>
            <Textarea
              {...form.register("description")}
              placeholder="Describe your issue in detail - what happened, what you expected, any error messages, steps to reproduce..."
              rows={5}
            />
            <p className="text-[0.625rem] text-red-500 mt-1">
              {form.formState.errors.description?.message}
            </p>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-5 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-3">
              <Label className="text-xs font-medium text-gray-900 dark:text-white">
                Attachments
              </Label>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {attachedFiles.length}/{MAX_FILES} files
                {totalAttachmentSize > 0 && ` - ${formatSize(totalAttachmentSize)}`}
                {" "} - Max 10 MB each
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              multiple
              accept=".pdf,.doc,.docx,.xlsx,.csv,.png,.jpg,.jpeg,.gif,.webp,.txt"
              onChange={(event) => {
                if (event.target.files) processFiles(event.target.files);
                event.target.value = "";
              }}
            />

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setIsDragging(false);
                if (event.dataTransfer.files) processFiles(event.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-lg px-4 py-5 text-center cursor-pointer transition-colors ${
                isDragging
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5"
                  : "border-gray-200 dark:border-zinc-700 hover:border-gray-300 dark:hover:border-zinc-600 hover:bg-gray-50/50 dark:hover:bg-zinc-900/50"
              } ${attachedFiles.length >= MAX_FILES ? "opacity-50 pointer-events-none" : ""}`}
            >
              <Upload
                className="w-6 h-6 mx-auto mb-1.5 text-gray-400 dark:text-zinc-500"
                style={{ color: isDragging ? "var(--brand-primary)" : undefined }}
                strokeWidth={1.5}
              />
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                <span className="text-[var(--brand-primary)]" style={{ fontWeight: 500 }}>Click to upload</span>{" "}or drag and drop
              </p>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 mt-0.5">
                PNG, JPG, PDF, DOCX, XLSX, CSV, TXT
              </p>
            </div>

            {attachedFiles.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {attachedFiles.map((f) => {
                  const Icon = getFileIcon(f.type);
                  const iconColor = getFileIconColor(f.type);
                  return (
                    <div key={f.id} className="flex items-center gap-3 px-3 py-2 rounded-md bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800 group">
                      <span className="w-7 h-7 rounded flex items-center justify-center shrink-0" style={{ backgroundColor: iconColor.bg }}>
                        <Icon className="w-3.5 h-3.5" style={{ color: iconColor.color }} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-gray-700 dark:text-zinc-300 truncate" style={{ fontWeight: 500 }} title={f.name}>
                          {f.name}
                        </p>
                        <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{f.size}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFile(f.id)}
                        className="w-6 h-6 rounded flex items-center justify-center opacity-0 group-hover:opacity-100 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-500" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="px-4 md:px-6 py-4 flex items-center justify-between">
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
              Our support team typically responds within 4-12 hours during business hours.
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" type="button" onClick={() => navigateTo("/support/tickets")} className="gap-1.5">
                <X className="w-3.5 h-3.5" />
                Cancel
              </Button>
              <Button
                size="sm"
                type="submit"
                disabled={form.formState.isSubmitting}
                className="gap-1.5"
                style={{ backgroundColor: "var(--brand-primary)", borderColor: "var(--brand-primary)" }}
              >
                <Send className="w-3.5 h-3.5" />
                Submit Ticket
              </Button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
