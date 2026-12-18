"use client";

import { useParams, useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useMemo, useState } from "react";
import { Check, RotateCcw, Eye } from "lucide-react";
import { Controller, type FieldErrors, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { LexicalEditor } from "@/components/admin/ui/LexicalEditor";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { rolesService, type RoleItem } from "@/services/roles.service";
import { tenantsService, type TenantOptionEntity } from "@/services/tenants.service";
import { announcementsService } from "@/services/announcements.service";

const announcementSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, "Announcement title must be at least 2 characters")
      .max(160, "Announcement title cannot exceed 160 characters"),
    message: z.string().trim().min(1, "Message is required"),
    type: z.enum(["info", "warning", "critical"]),
    status: z.enum(["draft", "scheduled", "active", "archived"]),
    audience: z.enum(["all_users", "admins", "tenants", "specific_role"]),
    targetRoleId: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    deliveryScope: z
      .enum(["current_tenant", "all_tenants", "selected_tenants"])
      .optional(),
    selectedTenantIds: z.array(z.string()).optional(),
    isPriority: z.boolean(),
    showOnLogin: z.boolean(),
    allowDismiss: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const hasStart = Boolean(values.startDate?.trim());
    const hasEnd = Boolean(values.endDate?.trim());

    if (values.status === "scheduled" && (!hasStart || !hasEnd)) {
      ctx.addIssue({
        code: "custom",
        path: ["startDate"],
        message: "Start and end date are required for scheduled status",
      });
    }

    if (hasStart !== hasEnd) {
      ctx.addIssue({
        code: "custom",
        path: ["endDate"],
        message: "Both start and end date must be provided together",
      });
    }

    if (hasStart && hasEnd) {
      const start = new Date(values.startDate!);
      const end = new Date(values.endDate!);
      if (Number.isNaN(start.getTime())) {
        ctx.addIssue({
          code: "custom",
          path: ["startDate"],
          message: "Start date is invalid",
        });
      }
      if (Number.isNaN(end.getTime())) {
        ctx.addIssue({
          code: "custom",
          path: ["endDate"],
          message: "End date is invalid",
        });
      }
      if (
        !Number.isNaN(start.getTime()) &&
        !Number.isNaN(end.getTime()) &&
        end <= start
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["endDate"],
          message: "End date must be after start date",
        });
      }
    }
    if (values.audience === "specific_role" && !values.targetRoleId) {
      ctx.addIssue({
        code: "custom",
        path: ["targetRoleId"],
        message: "Select a role for specific role audience",
      });
    }
    const deliveryScope = values.deliveryScope ?? "current_tenant";
    if (deliveryScope !== "current_tenant" && values.audience === "specific_role") {
      ctx.addIssue({
        code: "custom",
        path: ["audience"],
        message:
          "Specific role audience is not supported for cross-tenant announcements",
      });
    }
    if (deliveryScope === "selected_tenants" && (values.selectedTenantIds?.length ?? 0) === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["selectedTenantIds"],
        message: "Select at least one tenant",
      });
    }
  });

type AnnouncementFormValues = z.infer<typeof announcementSchema>;

const defaultValues: AnnouncementFormValues = {
  title: "",
  message: "",
  type: "info",
  status: "draft",
  audience: "all_users",
  targetRoleId: "",
  startDate: "",
  endDate: "",
  deliveryScope: "current_tenant",
  selectedTenantIds: [],
  isPriority: false,
  showOnLogin: false,
  allowDismiss: true,
};

function getWordCount(html: string): number {
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.split(" ").filter(Boolean).length : 0;
}

function toLocalDateTimeInput(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  const adjusted = new Date(parsed.getTime() - parsed.getTimezoneOffset() * 60000);
  return adjusted.toISOString().slice(0, 16);
}

function toIsoString(value: string): string {
  const parsed = new Date(value);
  return parsed.toISOString();
}

function mapApiValidationError(
  message: string,
  setError: ReturnType<typeof useForm<AnnouncementFormValues>>["setError"],
): keyof AnnouncementFormValues | null {
  const lowered = message.toLowerCase();
  const mapping: Array<{ needle: string; field: keyof AnnouncementFormValues }> = [
    { needle: "title", field: "title" },
    { needle: "message", field: "message" },
    { needle: "type", field: "type" },
    { needle: "status", field: "status" },
    { needle: "audience", field: "audience" },
    { needle: "targetrole", field: "targetRoleId" },
    { needle: "tenant", field: "selectedTenantIds" },
    { needle: "start", field: "startDate" },
    { needle: "end", field: "endDate" },
  ];

  for (const item of mapping) {
    if (lowered.includes(item.needle)) {
      setError(item.field, { type: "server", message });
      return item.field;
    }
  }

  return null;
}

interface AnnouncementFormProps {
  announcementId?: string;
}

export function AnnouncementForm({ announcementId }: AnnouncementFormProps) {
  const params = useParams<{ id?: string | string[] }>();
  const routeAnnouncementId =
    typeof params?.id === "string"
      ? params.id
      : Array.isArray(params?.id)
        ? params.id[0]
        : undefined;
  const effectiveAnnouncementId = announcementId ?? routeAnnouncementId;
  const mode = effectiveAnnouncementId ? "edit" : "create";
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { user } = useAuth();
  const isPlatformAdmin = user?.userType === "ADMIN";

  const [showPreview, setShowPreview] = useState(false);
  const [activeTab, setActiveTab] = useState<"message" | "schedule">(
    "message",
  );
  const [editorKey, setEditorKey] = useState(0);
  const [editorInitialHtml, setEditorInitialHtml] = useState("");
  const [loadingData, setLoadingData] = useState(mode === "edit");
  const [submitting, setSubmitting] = useState(false);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [tenantOptions, setTenantOptions] = useState<TenantOptionEntity[]>([]);

  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    setValue,
    setError,
    formState: { errors },
  } = useForm<AnnouncementFormValues>({
    resolver: zodResolver(announcementSchema),
    defaultValues,
  });

  const values = watch();
  const isScheduledStatus = values.status === "scheduled";
  const getTabForField = (
    field: keyof AnnouncementFormValues,
  ): "message" | "schedule" | null => {
    if (field === "message") return "message";
    if (field === "startDate" || field === "endDate") return "schedule";
    return null;
  };

  const selectedRoleName = useMemo(() => {
    if (!values.targetRoleId) {
      return "No role selected";
    }
    const role = roles.find((item) => item.id === values.targetRoleId);
    return role?.name ?? "Unknown role";
  }, [roles, values.targetRoleId]);

  useEffect(() => {
    const loadRoles = async () => {
      try {
        const response = await rolesService.getRoles({}, { page: 1, pageSize: 100 });
        setRoles(response.data);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load roles");
      }
    };

    void loadRoles();
  }, []);

  useEffect(() => {
    if (!isPlatformAdmin || mode !== "create") {
      return;
    }

    const loadTenants = async () => {
      try {
        const options = await tenantsService.getTenantOptions();
        setTenantOptions(options);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load tenants");
      }
    };

    void loadTenants();
  }, [isPlatformAdmin, mode]);

  useEffect(() => {
    if (!effectiveAnnouncementId) {
      return;
    }

    const loadAnnouncement = async () => {
      try {
        setLoadingData(true);
        const data = await announcementsService.getAnnouncementById(
          effectiveAnnouncementId,
        );
        reset({
          title: data.title,
          message: data.message,
          type: data.type as AnnouncementFormValues["type"],
          status: data.status as AnnouncementFormValues["status"],
          audience: data.audience as AnnouncementFormValues["audience"],
          targetRoleId: data.targetRoleIds?.[0] ?? "",
          startDate: toLocalDateTimeInput(data.startAt),
          endDate: toLocalDateTimeInput(data.endAt),
          deliveryScope: "current_tenant",
          selectedTenantIds: [],
          isPriority: data.isPriority,
          showOnLogin: data.showOnLogin,
          allowDismiss: data.allowDismiss,
        });
        setEditorInitialHtml(data.message ?? "");
        setEditorKey((prev) => prev + 1);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load announcement",
        );
      } finally {
        setLoadingData(false);
      }
    };

    void loadAnnouncement();
  }, [effectiveAnnouncementId, reset]);

  const onSubmit = async (formValues: AnnouncementFormValues) => {
    try {
      setSubmitting(true);
      const payload = {
        title: formValues.title.trim(),
        message: formValues.message,
        type: formValues.type,
        status: formValues.status,
        audience: formValues.audience,
        targetRoleIds:
          formValues.audience === "specific_role" && formValues.targetRoleId
            ? [formValues.targetRoleId]
            : undefined,
        startAt: formValues.startDate?.trim()
          ? toIsoString(formValues.startDate)
          : undefined,
        endAt: formValues.endDate?.trim()
          ? toIsoString(formValues.endDate)
          : undefined,
        isPriority: formValues.isPriority,
        showOnLogin: formValues.showOnLogin,
        allowDismiss: formValues.allowDismiss,
      };

      if (mode === "edit" && effectiveAnnouncementId) {
        await announcementsService.updateAnnouncement(effectiveAnnouncementId, payload);
        toast.success("Announcement updated successfully");
      } else {
        if (isPlatformAdmin && formValues.deliveryScope !== "current_tenant") {
          const broadcast = await announcementsService.createCrossTenantAnnouncement({
            ...payload,
            audience: formValues.audience as "all_users" | "admins" | "tenants",
            deliveryScope:
              formValues.deliveryScope === "all_tenants"
                ? "all_tenants"
                : "selected_tenants",
            tenantIds:
              formValues.deliveryScope === "selected_tenants"
                ? formValues.selectedTenantIds
                : undefined,
          });
          toast.success(
            `Announcement broadcast created for ${broadcast.createdCount} tenant(s)`,
          );
        } else {
          await announcementsService.createAnnouncement(payload);
          toast.success("Announcement created successfully");
        }
      }

      router.push("/communications/announcements");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : mode === "edit"
            ? "Failed to update announcement"
            : "Failed to create announcement";
      const mappedField = mapApiValidationError(message, setError);
      if (mappedField) {
        const tab = getTabForField(mappedField);
        if (tab) {
          setActiveTab(tab);
        }
        toast.error("Please fix the highlighted field and try again");
      } else {
        toast.error(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const onInvalid = (formErrors: FieldErrors<AnnouncementFormValues>) => {
    const firstField = Object.keys(formErrors)[0] as
      | keyof AnnouncementFormValues
      | undefined;
    if (firstField) {
      const tab = getTabForField(firstField);
      if (tab) {
        setActiveTab(tab);
      }
    }
    toast.error("Please fix validation errors before submitting");
  };

  const handleReset = () => {
    reset(defaultValues);
    setEditorInitialHtml("");
    setEditorKey((prev) => prev + 1);
  };

  return (
    <>
      <PageHeader
        title={mode === "edit" ? "Edit" : "Create"}
        breadcrumbs={[
          {
            label: "Communications",
            onClick: () => {},
          },
          {
            label: "Announcement",
            onClick: () => router.push("/communications/announcements"),
          },
          { label: mode === "edit" ? "Edit" : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
            disabled: submitting || loadingData,
          },
          {
            label: "Preview",
            icon: Eye,
            onClick: () => setShowPreview(true),
            variant: "outline",
          },
          {
            label:
              mode === "edit"
                ? submitting
                  ? "Updating..."
                  : "Update Announcement"
                : submitting
                  ? "Creating..."
                  : "Create Announcement",
            icon: Check,
            onClick: handleSubmit(onSubmit, onInvalid),
            variant: "primary",
            disabled: submitting || loadingData,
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
                      Main details about the announcement
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Announcement Title <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      placeholder="e.g. System Maintenance Scheduled"
                      {...register("title")}
                    />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      Keep it clear and concise
                    </p>
                    {errors.title?.message && (
                      <p className="text-xs text-red-500 mt-1">{errors.title.message}</p>
                    )}
                  </div>
                </div>
              </div>

              <Tabs
                value={activeTab}
                onValueChange={(value) =>
                  setActiveTab(value as "message" | "schedule")
                }
                className="w-full"
              >
                <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] flex-shrink-0">
                  <TabsTrigger
                    value="message"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
                  >
                    Message
                  </TabsTrigger>
                  <TabsTrigger
                    value="schedule"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
                  >
                    Schedule
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="message" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-4">
                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Message <span className="text-red-500">*</span>
                        </Label>
                        <Controller
                          name="message"
                          control={control}
                          render={({ field }) => (
                            <LexicalEditor
                              key={editorKey}
                              initialHtml={editorInitialHtml}
                              onChange={field.onChange}
                              placeholder="Write your announcement message..."
                            />
                          )}
                        />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          {getWordCount(values.message || "")} words
                        </p>
                        {errors.message?.message && (
                          <p className="text-xs text-red-500 mt-1">{errors.message.message}</p>
                        )}
                      </div>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="schedule" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                          Schedule
                        </h3>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          {isScheduledStatus
                            ? "Set when the announcement should be visible (required for scheduled status)"
                            : "Optional for non-scheduled status"}
                        </p>
                      </div>

                      <div className="grid md:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Start Date{" "}
                            {isScheduledStatus && (
                              <span className="text-red-500">*</span>
                            )}
                          </Label>
                          <Input type="datetime-local" {...register("startDate")} />
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                            {isScheduledStatus
                              ? "When to show the announcement"
                              : "Optional: set visibility start time"}
                          </p>
                          {errors.startDate?.message && (
                            <p className="text-xs text-red-500 mt-1">
                              {errors.startDate.message}
                            </p>
                          )}
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            End Date{" "}
                            {isScheduledStatus && (
                              <span className="text-red-500">*</span>
                            )}
                          </Label>
                          <Input type="datetime-local" {...register("endDate")} />
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                            {isScheduledStatus
                              ? "When to hide the announcement"
                              : "Optional: set visibility end time"}
                          </p>
                          {errors.endDate?.message && (
                            <p className="text-xs text-red-500 mt-1">{errors.endDate.message}</p>
                          )}
                        </div>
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
                    Type
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Select announcement severity.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Announcement Type <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    name="type"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="info">Info</SelectItem>
                          <SelectItem value="warning">Warning</SelectItem>
                          <SelectItem value="critical">Critical</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.type?.message && (
                    <p className="text-xs text-red-500 mt-1">{errors.type.message}</p>
                  )}
                </div>
              </div>

              <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Status
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Control announcement visibility.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Announcement Status <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    name="status"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="draft">Draft</SelectItem>
                          <SelectItem value="scheduled">Scheduled</SelectItem>
                          <SelectItem value="active">Active</SelectItem>
                          <SelectItem value="archived">Archived</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.status?.message && (
                    <p className="text-xs text-red-500 mt-1">{errors.status.message}</p>
                  )}
                </div>
              </div>

              <div className="px-4 py-4">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Audience
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Who should see this announcement.
                  </p>
                </div>
                <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Target Audience <span className="text-red-500">*</span>
                    </Label>
                  <Controller
                    name="audience"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all_users">All Users</SelectItem>
                          <SelectItem value="admins">Administrators Only</SelectItem>
                          <SelectItem value="tenants">Tenant Users</SelectItem>
                          <SelectItem value="specific_role">Specific Role</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.audience?.message && (
                    <p className="text-xs text-red-500 mt-1">{errors.audience.message}</p>
                  )}
                </div>

                {values.audience === "specific_role" && (
                  <div className="mt-4">
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Role <span className="text-red-500">*</span>
                    </Label>
                    <Controller
                      name="targetRoleId"
                      control={control}
                      render={({ field }) => (
                        <Select value={field.value || ""} onValueChange={field.onChange}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select role" />
                          </SelectTrigger>
                          <SelectContent>
                            {roles.map((role) => (
                              <SelectItem key={role.id} value={role.id}>
                                {role.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {errors.targetRoleId?.message && (
                      <p className="text-xs text-red-500 mt-1">
                        {errors.targetRoleId.message}
                      </p>
                    )}
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-2">
                      Selected role: {selectedRoleName}
                    </p>
                  </div>
                )}

                {mode === "create" && isPlatformAdmin && (
                  <div className="mt-4 border-t border-gray-200 dark:border-zinc-800 pt-4">
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Tenant Delivery Scope
                    </Label>
                    <Controller
                      name="deliveryScope"
                      control={control}
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="current_tenant">Current Tenant</SelectItem>
                            <SelectItem value="all_tenants">All Tenants</SelectItem>
                            <SelectItem value="selected_tenants">
                              Selected Tenants
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                    {values.deliveryScope === "selected_tenants" && (
                      <div className="mt-3 max-h-44 overflow-y-auto space-y-2 border rounded-md border-gray-200 dark:border-zinc-800 p-2">
                        {tenantOptions.map((tenant) => {
                          const checked = (values.selectedTenantIds ?? []).includes(
                            tenant.id,
                          );
                          return (
                            <div
                              key={tenant.id}
                              className="flex items-center gap-2 text-xs text-gray-900 dark:text-white"
                            >
                              <Checkbox
                                checked={checked}
                                onCheckedChange={(next) => {
                                  const current = values.selectedTenantIds ?? [];
                                  const updated = next
                                    ? [...current, tenant.id]
                                    : current.filter((id) => id !== tenant.id);
                                  setValue("selectedTenantIds", updated, {
                                    shouldDirty: true,
                                    shouldValidate: true,
                                  });
                                }}
                              />
                              <span>{tenant.name}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {errors.selectedTenantIds?.message && (
                      <p className="text-xs text-red-500 mt-1">
                        {errors.selectedTenantIds.message}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Announcement Preview</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div
              className={`border rounded-lg p-4 ${
                values.type === "info"
                  ? "bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900"
                  : values.type === "warning"
                    ? "bg-yellow-50 dark:bg-yellow-950/20 border-yellow-200 dark:border-yellow-900"
                    : "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900"
              }`}
            >
              <div className="flex items-start justify-between mb-2">
                <h3
                  className={`font-semibold ${
                    values.type === "info"
                      ? "text-blue-900 dark:text-blue-300"
                      : values.type === "warning"
                        ? "text-yellow-900 dark:text-yellow-300"
                        : "text-red-900 dark:text-red-300"
                  }`}
                >
                  {values.isPriority ? "Priority: " : ""}
                  {values.title || "Announcement Title"}
                </h3>
                {values.allowDismiss && (
                  <span
                    className={`text-xs opacity-50 ${
                      values.type === "info"
                        ? "text-blue-900 dark:text-blue-300"
                        : values.type === "warning"
                          ? "text-yellow-900 dark:text-yellow-300"
                          : "text-red-900 dark:text-red-300"
                    }`}
                  >
                    x
                  </span>
                )}
              </div>

              <div
                className={`${
                  values.type === "info"
                    ? "text-blue-900 dark:text-blue-100"
                    : values.type === "warning"
                      ? "text-yellow-900 dark:text-yellow-100"
                      : "text-red-900 dark:text-red-100"
                }`}
              >
                <div className="prose prose-sm dark:prose-invert max-w-none">
                  {values.message ? (
                    <div dangerouslySetInnerHTML={{ __html: values.message }} />
                  ) : (
                    <p className="italic opacity-50">No message content yet...</p>
                  )}
                </div>
              </div>
            </div>

            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-gray-50 dark:bg-zinc-900/50 p-4">
              <h4 className="text-sm font-semibold text-gray-900 dark:text-white mb-3">
                Announcement Details
              </h4>
              <div className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-gray-600 dark:text-zinc-400">Type:</span>
                  <p className="text-gray-900 dark:text-white font-medium capitalize mt-1">
                    {values.type}
                  </p>
                </div>
                <div>
                  <span className="text-gray-600 dark:text-zinc-400">Status:</span>
                  <p className="text-gray-900 dark:text-white font-medium capitalize mt-1">
                    {values.status}
                  </p>
                </div>
                <div>
                  <span className="text-gray-600 dark:text-zinc-400">Audience:</span>
                  <p className="text-gray-900 dark:text-white font-medium mt-1">
                    {values.audience}
                  </p>
                </div>
                <div>
                  <span className="text-gray-600 dark:text-zinc-400">Priority:</span>
                  <p className="text-gray-900 dark:text-white font-medium mt-1">
                    {values.isPriority ? "Yes" : "No"}
                  </p>
                </div>
                <div className="col-span-2">
                  <span className="text-gray-600 dark:text-zinc-400">Schedule:</span>
                  <p className="text-gray-900 dark:text-white font-medium mt-1">
                    {values.startDate && values.endDate
                      ? `${new Date(values.startDate).toLocaleString()} - ${new Date(values.endDate).toLocaleString()}`
                      : "No schedule set"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
