"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Check, RotateCcw, Paperclip, X } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { supportTicketsService } from "@/services/support-tickets.service";
import { tenantsService, type TenantOptionEntity } from "@/services/tenants.service";

const createTicketSchema = z.object({
  subject: z
    .string()
    .trim()
    .min(2, "Subject must be at least 2 characters")
    .max(200, "Subject cannot exceed 200 characters"),
  description: z.string().trim().min(2, "Description is required"),
  priority: z.enum(["low", "medium", "high", "urgent"]),
  category: z.enum(["technical", "billing", "general", "feature_request"]),
  tenantId: z.string().optional(),
  requesterName: z.string().trim().max(160).optional(),
  requesterEmail: z.union([z.string().trim().email("Invalid email"), z.literal("")]),
});

type CreateTicketFormValues = z.infer<typeof createTicketSchema>;

const defaultValues: CreateTicketFormValues = {
  subject: "",
  description: "",
  priority: "medium",
  category: "general",
  tenantId: "",
  requesterName: "",
  requesterEmail: "",
};

function getWordCount(text: string): number {
  return text ? text.trim().split(/\s+/).filter(Boolean).length : 0;
}

function mapApiValidationError(
  message: string,
  setError: ReturnType<typeof useForm<CreateTicketFormValues>>["setError"],
): boolean {
  const lowered = message.toLowerCase();
  const mapping: Array<{
    needle: string;
    field: keyof CreateTicketFormValues;
  }> = [
    { needle: "subject", field: "subject" },
    { needle: "description", field: "description" },
    { needle: "priority", field: "priority" },
    { needle: "category", field: "category" },
    { needle: "tenant", field: "tenantId" },
    { needle: "name", field: "requesterName" },
    { needle: "email", field: "requesterEmail" },
  ];

  for (const item of mapping) {
    if (lowered.includes(item.needle)) {
      setError(item.field, { type: "server", message });
      return true;
    }
  }

  return false;
}

export function CreateTicket() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { user } = useAuth();
  const isPlatformAdmin = user?.userType === "ADMIN";
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [tenantOptions, setTenantOptions] = useState<TenantOptionEntity[]>([]);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
    watch,
  } = useForm<CreateTicketFormValues>({
    resolver: zodResolver(createTicketSchema),
    defaultValues,
  });

  const description = watch("description") || "";

  useEffect(() => {
    if (!isPlatformAdmin) {
      setTenantOptions([]);
      return;
    }

    const loadTenants = async () => {
      try {
        const tenants = await tenantsService.getTenantOptions();
        setTenantOptions(tenants);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load tenants");
      }
    };

    void loadTenants();
  }, [isPlatformAdmin]);

  const totalAttachmentSizeLabel = useMemo(() => {
    const totalBytes = attachments.reduce((acc, file) => acc + file.size, 0);
    if (totalBytes < 1024) {
      return `${totalBytes} B`;
    }
    if (totalBytes < 1024 * 1024) {
      return `${(totalBytes / 1024).toFixed(1)} KB`;
    }
    return `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`;
  }, [attachments]);

  const handleReset = () => {
    reset(defaultValues);
    setAttachments([]);
  };

  const onSubmit = async (values: CreateTicketFormValues) => {
    if (isPlatformAdmin && !values.tenantId) {
      setError("tenantId", { type: "manual", message: "Tenant is required" });
      toast.error("Please select a tenant");
      return;
    }

    try {
      const payload = {
        subject: values.subject.trim(),
        description: values.description.trim(),
        priority: values.priority,
        category: values.category,
        tenantId: values.tenantId?.trim() || undefined,
        requesterName: values.requesterName?.trim() || undefined,
        requesterEmail: values.requesterEmail?.trim() || undefined,
        attachments,
      };

      if (isPlatformAdmin) {
        await supportTicketsService.createAdminTicket(payload);
      } else {
        await supportTicketsService.createTicket(payload);
      }

      toast.success("Support ticket created successfully");
      router.push("/support/tickets");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to create support ticket";

      if (mapApiValidationError(message, setError)) {
        toast.error("Please fix the highlighted field and try again");
        return;
      }

      toast.error(message);
    }
  };

  return (
    <>
      <PageHeader
        title="Create Ticket"
        breadcrumbs={[
          { label: "Support" },
          {
            label: "Tickets",
            onClick: () => router.push("/support/tickets"),
          },
          { label: "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
            disabled: isSubmitting,
          },
          {
            label: isSubmitting ? "Creating..." : "Create Ticket",
            icon: Check,
            onClick: handleSubmit(onSubmit),
            variant: "primary",
            disabled: isSubmitting,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="grid lg:grid-cols-[1fr_320px] gap-4">
          <div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                      Basic Information
                    </h3>
                    <p className="text-xs text-gray-600 dark:text-zinc-400">
                      Main details about the support ticket
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Subject <span className="text-red-500">*</span>
                    </Label>
                    <Input placeholder="e.g. Unable to login" {...register("subject")} />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      Brief summary of the issue
                    </p>
                    {errors.subject?.message && (
                      <p className="text-xs text-red-500 mt-1">{errors.subject.message}</p>
                    )}
                  </div>
                </div>
              </div>

              <Tabs defaultValue="details" className="w-full">
                <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] flex-shrink-0">
                  <TabsTrigger
                    value="details"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
                  >
                    Details
                  </TabsTrigger>
                  <TabsTrigger
                    value="requester"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
                  >
                    Requester Info
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="details" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-4">
                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Description <span className="text-red-500">*</span>
                        </Label>
                        <Textarea
                          placeholder="Provide detailed information about the issue..."
                          className="min-h-[300px]"
                          {...register("description")}
                        />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          {getWordCount(description)} words
                        </p>
                        {errors.description?.message && (
                          <p className="text-xs text-red-500 mt-1">
                            {errors.description.message}
                          </p>
                        )}
                      </div>

                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Attachments
                        </Label>
                        <div className="flex items-center gap-2 mb-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => fileInputRef.current?.click()}
                          >
                            <Paperclip className="w-4 h-4 mr-2" />
                            Add Files
                          </Button>
                          <span className="text-xs text-gray-500 dark:text-zinc-500">
                            {attachments.length} file(s), {totalAttachmentSizeLabel}
                          </span>
                        </div>
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          className="hidden"
                          onChange={(event) => {
                            const files = Array.from(event.target.files || []);
                            if (files.length === 0) {
                              return;
                            }
                            setAttachments((prev) => [...prev, ...files]);
                            event.target.value = "";
                          }}
                        />
                        {attachments.length > 0 && (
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
                                      prev.filter((_, itemIndex) => itemIndex !== index),
                                    )
                                  }
                                >
                                  <X className="w-3 h-3" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="requester" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-4">
                      {isPlatformAdmin && (
                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Tenant <span className="text-red-500">*</span>
                          </Label>
                          <Controller
                            name="tenantId"
                            control={control}
                            render={({ field }) => (
                              <Select
                                value={field.value || ""}
                                onValueChange={field.onChange}
                              >
                                <SelectTrigger>
                                  <SelectValue placeholder="Select tenant" />
                                </SelectTrigger>
                                <SelectContent>
                                  {tenantOptions.map((tenant) => (
                                    <SelectItem key={tenant.id} value={tenant.id}>
                                      {tenant.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          />
                          {errors.tenantId?.message && (
                            <p className="text-xs text-red-500 mt-1">
                              {errors.tenantId.message}
                            </p>
                          )}
                        </div>
                      )}

                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Requester Name
                        </Label>
                        <Input placeholder="e.g. John Doe" {...register("requesterName")} />
                        {errors.requesterName?.message && (
                          <p className="text-xs text-red-500 mt-1">
                            {errors.requesterName.message}
                          </p>
                        )}
                      </div>

                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Email Address
                        </Label>
                        <Input
                          type="email"
                          placeholder="e.g. john@example.com"
                          {...register("requesterEmail")}
                        />
                        {errors.requesterEmail?.message && (
                          <p className="text-xs text-red-500 mt-1">
                            {errors.requesterEmail.message}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          </div>

          <div>
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
              <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Priority
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Set ticket urgency level.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Ticket Priority <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    name="priority"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="low">Low</SelectItem>
                          <SelectItem value="medium">Medium</SelectItem>
                          <SelectItem value="high">High</SelectItem>
                          <SelectItem value="urgent">Urgent</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.priority?.message && (
                    <p className="text-xs text-red-500 mt-1">{errors.priority.message}</p>
                  )}
                </div>
              </div>

              <div className="px-4 py-4">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Category
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Type of support request.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Ticket Category <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    name="category"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="technical">Technical</SelectItem>
                          <SelectItem value="billing">Billing</SelectItem>
                          <SelectItem value="general">General</SelectItem>
                          <SelectItem value="feature_request">Feature Request</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.category?.message && (
                    <p className="text-xs text-red-500 mt-1">{errors.category.message}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

