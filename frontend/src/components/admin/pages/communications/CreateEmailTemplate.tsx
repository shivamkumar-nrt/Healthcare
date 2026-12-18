"use client";

import { useParams, useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, RotateCcw, Eye, Braces } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { LexicalEditor } from "@/components/admin/ui/LexicalEditor";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  emailTemplatesService,
  type EmailTemplateIdentifierOption,
  type EmailTemplateLayoutPresetOption,
  type PreviewEmailTemplateResponse,
} from "@/services/email-templates.service";

const emailTemplateSchema = z.object({
  name: z.string().trim().min(2, "Template name must be at least 2 characters"),
  identifier: z.string().trim().min(1, "Identifier is required"),
  layoutKey: z.string().trim().min(1, "Layout preset is required"),
  subject: z.string().trim().min(1, "Subject is required").max(200),
  previewText: z.string().trim().max(200).optional(),
  htmlContent: z.string().trim().min(1, "Email content is required"),
  category: z.string().trim().min(1),
  status: z.string().trim().min(1),
  isActive: z.boolean(),
});

type EmailTemplateFormValues = z.infer<typeof emailTemplateSchema>;

const defaultValues: EmailTemplateFormValues = {
  name: "",
  identifier: "",
  layoutKey: "",
  subject: "",
  previewText: "",
  htmlContent: "",
  category: "transactional",
  status: "draft",
  isActive: false,
};

function getWordCount(html: string): number {
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text ? text.split(" ").filter(Boolean).length : 0;
}

function mapApiValidationError(
  message: string,
  setError: ReturnType<typeof useForm<EmailTemplateFormValues>>["setError"],
) {
  const lowered = message.toLowerCase();
  const mapping: Array<{ needle: string; field: keyof EmailTemplateFormValues }> = [
    { needle: "name", field: "name" },
    { needle: "identifier", field: "identifier" },
    { needle: "layout", field: "layoutKey" },
    { needle: "subject", field: "subject" },
    { needle: "preview", field: "previewText" },
    { needle: "htmlcontent", field: "htmlContent" },
  ];

  for (const { needle, field } of mapping) {
    if (lowered.includes(needle)) {
      setError(field, { type: "server", message });
      return true;
    }
  }

  return false;
}

export function CreateEmailTemplate() {
  const params = useParams<{ id?: string | string[] }>();
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const subjectInputRef = useRef<HTMLInputElement | null>(null);
  const templateId =
    typeof params?.id === "string"
      ? params.id
      : Array.isArray(params?.id)
        ? params.id[0]
        : undefined;
  const isEditMode = Boolean(templateId);

  const [activeTab, setActiveTab] = useState("design");
  const [showPreview, setShowPreview] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [editorInitialHtml, setEditorInitialHtml] = useState("");
  const [editorInsertToken, setEditorInsertToken] = useState<string | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<PreviewEmailTemplateResponse | null>(null);
  const [identifierOptions, setIdentifierOptions] = useState<EmailTemplateIdentifierOption[]>([]);
  const [layoutOptions, setLayoutOptions] = useState<EmailTemplateLayoutPresetOption[]>([]);

  const {
    register,
    control,
    handleSubmit,
    watch,
    trigger,
    reset,
    setValue,
    setError,
    formState: { errors },
  } = useForm<EmailTemplateFormValues>({
    resolver: zodResolver(emailTemplateSchema),
    defaultValues,
  });

  const values = watch();
  const selectedIdentifierMeta = useMemo(
    () => identifierOptions.find((item) => item.identifier === values.identifier),
    [identifierOptions, values.identifier],
  );
  const variableOptions = selectedIdentifierMeta?.variables ?? [];
  const subjectField = register("subject");

  useEffect(() => {
    const loadOptions = async () => {
      try {
        setLoadingOptions(true);
        const [identifiers, layouts] = await Promise.all([
          emailTemplatesService.getIdentifiers(),
          emailTemplatesService.getLayoutPresets(),
        ]);
        setIdentifierOptions(identifiers);
        setLayoutOptions(layouts);
        if (!values.identifier && identifiers.length > 0) {
          setValue("identifier", identifiers[0].identifier, { shouldValidate: true });
        }
        if (!values.layoutKey && layouts.length > 0) {
          setValue("layoutKey", layouts[0].key, { shouldValidate: true });
        }
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load template options",
        );
      } finally {
        setLoadingOptions(false);
      }
    };

    void loadOptions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!templateId) {
      return;
    }

    const loadTemplate = async () => {
      try {
        setSubmitting(true);
        const template = await emailTemplatesService.getTemplateById(templateId);
        reset({
          name: template.name ?? "",
          identifier: template.identifier ?? "",
          layoutKey: template.layoutKey ?? "",
          subject: template.subject ?? "",
          previewText: template.previewText ?? "",
          htmlContent: template.htmlContent ?? "",
          category: template.category ?? "transactional",
          status: template.status ?? "draft",
          isActive: Boolean(template.isActive),
        });
        setEditorInitialHtml(template.htmlContent ?? "");
        setEditorKey((prev) => prev + 1);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load email template",
        );
        router.push("/communications/email-templates");
      } finally {
        setSubmitting(false);
      }
    };

    void loadTemplate();
  }, [templateId, reset, router]);

  useEffect(() => {
    setValue("isActive", values.status === "active", { shouldDirty: true });
  }, [setValue, values.status]);

  const insertSubjectVariable = (key: string) => {
    const token = `{{${key}}}`;
    const current = values.subject || "";
    const input = subjectInputRef.current;
    const start = input?.selectionStart ?? current.length;
    const end = input?.selectionEnd ?? current.length;
    const next = `${current.slice(0, start)}${token}${current.slice(end)}`;

    setValue("subject", next, { shouldDirty: true, shouldValidate: true });

    if (input) {
      window.requestAnimationFrame(() => {
        const caret = start + token.length;
        input.focus();
        input.setSelectionRange(caret, caret);
      });
    }
  };

  const insertEditorVariable = (key: string) => {
    setEditorInsertToken(`{{${key}}}`);
  };

  const openPreview = async () => {
    const isValid = await trigger([
      "identifier",
      "layoutKey",
      "subject",
      "htmlContent",
    ]);
    if (!isValid) {
      toast.error("Fix validation errors before previewing the template");
      return;
    }

    try {
      setPreviewLoading(true);
      const rendered = await emailTemplatesService.previewTemplate({
        identifier: values.identifier,
        layoutKey: values.layoutKey,
        subject: values.subject,
        previewText: values.previewText?.trim() || undefined,
        htmlContent: values.htmlContent,
      });
      setPreviewData(rendered);
      setShowPreview(true);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to render email preview",
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const onSubmit = async (formValues: EmailTemplateFormValues) => {
    try {
      setSubmitting(true);
      const payload = {
        name: formValues.name.trim(),
        identifier: formValues.identifier,
        layoutKey: formValues.layoutKey,
        subject: formValues.subject.trim(),
        previewText: formValues.previewText?.trim() || undefined,
        htmlContent: formValues.htmlContent,
        category: formValues.category.trim(),
        status: formValues.status.trim(),
        isActive: formValues.status.trim().toLowerCase() === "active",
      };

      if (isEditMode && templateId) {
        await emailTemplatesService.updateTemplate(templateId, payload);
      } else {
        await emailTemplatesService.createTemplate(payload);
      }

      toast.success(
        isEditMode
          ? "Email template updated successfully"
          : "Email template created successfully",
      );
      router.push("/communications/email-templates");
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : isEditMode
          ? "Failed to update email template"
          : "Failed to create email template";
      const mapped = mapApiValidationError(message, setError);
      if (!mapped) {
        toast.error(message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    reset(defaultValues);
    setEditorInitialHtml("");
    setPreviewData(null);
    setEditorInsertToken(null);
    if (identifierOptions.length > 0) {
      setValue("identifier", identifierOptions[0].identifier);
    }
    if (layoutOptions.length > 0) {
      setValue("layoutKey", layoutOptions[0].key);
    }
    setEditorKey((prev) => prev + 1);
  };

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit" : "Create"}
        breadcrumbs={[
          {
            label: "Communications",
            onClick: () => console.log("Navigate to Communications"),
          },
          {
            label: "Email",
            onClick: () => router.push("/communications/email-templates"),
          },
          { label: isEditMode ? "Edit" : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
            disabled: submitting,
          },
          {
            label: previewLoading ? "Rendering..." : "Preview",
            icon: Eye,
            onClick: () => void openPreview(),
            variant: "outline",
            disabled: previewLoading || submitting || loadingOptions,
          },
          {
            label: submitting
              ? isEditMode
                ? "Saving..."
                : "Creating..."
              : isEditMode
                ? "Save Changes"
                : "Create Template",
            icon: Check,
            onClick: handleSubmit(onSubmit),
            variant: "primary",
            disabled: submitting || loadingOptions,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="grid lg:grid-cols-[1fr_320px] gap-4">
          <div className="space-y-4">
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Template Name <span className="text-red-500">*</span>
                    </Label>
                    <Input id="name" placeholder="e.g. Welcome Email" {...register("name")} />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      Internal name for this template
                    </p>
                    {errors.name?.message && (
                      <p className="text-xs text-red-500 mt-1">{errors.name.message}</p>
                    )}
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Identifier <span className="text-red-500">*</span>
                    </Label>
                    <Controller
                      name="identifier"
                      control={control}
                      render={({ field }) => (
                        <Select value={field.value} onValueChange={field.onChange}>
                          <SelectTrigger>
                            <SelectValue placeholder="Select identifier" />
                          </SelectTrigger>
                          <SelectContent>
                            {identifierOptions.map((item) => (
                              <SelectItem key={item.identifier} value={item.identifier}>
                                {item.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      {selectedIdentifierMeta?.description ||
                        `Unique ID: ${values.identifier || "template_identifier"}`}
                    </p>
                    {errors.identifier?.message && (
                      <p className="text-xs text-red-500 mt-1">{errors.identifier.message}</p>
                    )}
                  </div>
                </div>
              </div>

              <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
                <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                  <TabsTrigger
                    value="design"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
                  >
                    Design
                  </TabsTrigger>
                  <TabsTrigger
                    value="settings"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
                  >
                    Settings
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="design" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-4">
                      <div>
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <Label className="text-xs font-medium text-gray-900 dark:text-white">
                            Subject Line <span className="text-red-500">*</span>
                          </Label>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="outline" size="sm" className="h-8">
                                <Braces className="w-3.5 h-3.5 mr-1.5" />
                                Insert Variable
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-72">
                              {variableOptions.length === 0 ? (
                                <DropdownMenuItem disabled>
                                  No variables available
                                </DropdownMenuItem>
                              ) : (
                                variableOptions.map((variable) => (
                                  <DropdownMenuItem
                                    key={`subject-var-${variable.key}`}
                                    onClick={() => insertSubjectVariable(variable.key)}
                                    className="flex flex-col items-start gap-1 py-2"
                                  >
                                    <code className="font-mono text-xs text-[var(--brand-primary)]">
                                      {`{{${variable.key}}}`}
                                    </code>
                                    <span className="text-xs text-gray-600 dark:text-zinc-300 leading-relaxed">
                                      {variable.description}
                                    </span>
                                  </DropdownMenuItem>
                                ))
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                        <Input
                          id="subject"
                          placeholder="Welcome to {{company_name}}!"
                          {...subjectField}
                          ref={(element) => {
                            subjectField.ref(element);
                            subjectInputRef.current = element;
                          }}
                        />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          Use {"{{variable_name}}"} for dynamic content
                        </p>
                        {errors.subject?.message && (
                          <p className="text-xs text-red-500 mt-1">{errors.subject.message}</p>
                        )}
                      </div>

                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Preview Text
                        </Label>
                        <Input
                          id="previewText"
                          placeholder="This appears after the subject in email clients"
                          {...register("previewText")}
                        />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          {(values.previewText || "").length}/200 characters
                        </p>
                      </div>

                      <div>
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <Label className="text-xs font-medium text-gray-900 dark:text-white">
                            Email Content <span className="text-red-500">*</span>
                          </Label>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="outline" size="sm" className="h-8">
                                <Braces className="w-3.5 h-3.5 mr-1.5" />
                                Insert Variable
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-72">
                              {variableOptions.length === 0 ? (
                                <DropdownMenuItem disabled>
                                  No variables available
                                </DropdownMenuItem>
                              ) : (
                                variableOptions.map((variable) => (
                                  <DropdownMenuItem
                                    key={`body-var-${variable.key}`}
                                    onClick={() => insertEditorVariable(variable.key)}
                                    className="flex flex-col items-start gap-1 py-2"
                                  >
                                    <code className="font-mono text-xs text-[var(--brand-primary)]">
                                      {`{{${variable.key}}}`}
                                    </code>
                                    <span className="text-xs text-gray-600 dark:text-zinc-300 leading-relaxed">
                                      {variable.description}
                                    </span>
                                  </DropdownMenuItem>
                                ))
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                        <Controller
                          name="htmlContent"
                          control={control}
                          render={({ field }) => (
                            <LexicalEditor
                              key={editorKey}
                              onChange={field.onChange}
                              placeholder="Start writing your email content..."
                              initialHtml={editorInitialHtml}
                              insertToken={editorInsertToken}
                              onInsertHandled={() => setEditorInsertToken(null)}
                            />
                          )}
                        />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          {getWordCount(values.htmlContent || "")} words
                        </p>
                        {errors.htmlContent?.message && (
                          <p className="text-xs text-red-500 mt-1">{errors.htmlContent.message}</p>
                        )}
                      </div>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="settings" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-6">
                      <div className="space-y-4">
                        <div>
                          <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                            Template Variables
                          </h3>
                          <p className="text-xs text-gray-600 dark:text-zinc-400">
                            Variables available for{" "}
                            <span className="font-medium">
                              {selectedIdentifierMeta?.label || "selected identifier"}
                            </span>
                          </p>
                        </div>

                        <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-4 space-y-2">
                          {variableOptions.map((variable) => (
                            <div
                              key={`settings-var-${variable.key}`}
                              className="flex items-start justify-between gap-3 text-xs"
                            >
                              <div className="space-y-1">
                                <code className="text-[var(--brand-primary)] font-mono">{`{{${variable.key}}}`}</code>
                                <p className="text-gray-600 dark:text-zinc-400">
                                  {variable.description}
                                </p>
                              </div>
                              <span className="text-gray-500 dark:text-zinc-500 font-mono text-[0.6875rem]">
                                {String(variable.sampleValue)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          </div>

          <div className="space-y-4">
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
              <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Status
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Control template visibility.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Template Status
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
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="archived">Archived</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>
              </div>

              <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Layout Preset
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Header and footer design preset.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Template Layout <span className="text-red-500">*</span>
                  </Label>
                  <Controller
                    name="layoutKey"
                    control={control}
                    render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select layout" />
                        </SelectTrigger>
                        <SelectContent>
                          {layoutOptions.map((layout) => (
                            <SelectItem key={layout.key} value={layout.key}>
                              {layout.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.layoutKey?.message && (
                    <p className="text-xs text-red-500 mt-1">{errors.layoutKey.message}</p>
                  )}
                </div>
              </div>

              <div className="px-4 py-4">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Category
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Organize your templates.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Template Category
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
                            <SelectItem value="transactional">Transactional</SelectItem>
                            <SelectItem value="marketing">Marketing</SelectItem>
                            <SelectItem value="notification">Notification</SelectItem>
                            <SelectItem value="system">System</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="max-w-4xl h-[90vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle>Email Preview</DialogTitle>
          </DialogHeader>

          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-2 h-[78vh] overflow-hidden">
            {previewData?.html ? (
              <iframe
                title="Email render preview"
                srcDoc={previewData.html}
                className="w-full h-full rounded-md bg-white"
              />
            ) : (
              <div className="p-6">
                <p className="text-gray-400 dark:text-zinc-500 italic">
                  Preview is unavailable. Click Preview again after adding content.
                </p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
