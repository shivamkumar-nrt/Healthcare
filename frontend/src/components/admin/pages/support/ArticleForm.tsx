"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Eye, RotateCcw } from "lucide-react";
import { Controller, type FieldErrors, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { LexicalEditor } from "@/components/admin/ui/LexicalEditor";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { knowledgeBaseService } from "@/services/knowledge-base.service";
import {
  knowledgeBaseCategories,
  knowledgeBaseStatuses,
  categoryConfig,
} from "./knowledge-base.constants";
import {
  KNOWLEDGE_BASE_RENDER_CLASS,
  normalizeKnowledgeBaseHtml,
} from "@/components/admin/ui/lexical/render.config";
import { highlightCodeBlocks } from "@/components/admin/ui/lexical/highlight";

const articleSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Article title must be at least 2 characters")
    .max(200, "Article title cannot exceed 200 characters"),
  excerpt: z
    .string()
    .trim()
    .min(2, "Excerpt must be at least 2 characters")
    .max(500, "Excerpt cannot exceed 500 characters"),
  content: z.string().trim().min(2, "Article content is required"),
  category: z.enum(knowledgeBaseCategories),
  status: z.enum(knowledgeBaseStatuses),
  tags: z.string().trim().optional(),
});

type ArticleFormValues = z.infer<typeof articleSchema>;

const defaultValues: ArticleFormValues = {
  title: "",
  excerpt: "",
  content: "",
  category: "getting_started",
  status: "draft",
  tags: "",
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
  setError: ReturnType<typeof useForm<ArticleFormValues>>["setError"],
): keyof ArticleFormValues | null {
  const lowered = message.toLowerCase();
  const mapping: Array<{ needle: string; field: keyof ArticleFormValues }> = [
    { needle: "title", field: "title" },
    { needle: "excerpt", field: "excerpt" },
    { needle: "content", field: "content" },
    { needle: "category", field: "category" },
    { needle: "status", field: "status" },
    { needle: "tag", field: "tags" },
  ];

  for (const item of mapping) {
    if (lowered.includes(item.needle)) {
      setError(item.field, { type: "server", message });
      return item.field;
    }
  }

  return null;
}

interface ArticleFormProps {
  articleId?: string;
}

export function ArticleForm({ articleId }: ArticleFormProps) {
  const mode = articleId ? "edit" : "create";
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { user } = useAuth();
  const [showPreview, setShowPreview] = useState(false);
  const [activeTab, setActiveTab] = useState<"content" | "metadata">("content");
  const [editorKey, setEditorKey] = useState(0);
  const [editorInitialHtml, setEditorInitialHtml] = useState("");
  const [loadingData, setLoadingData] = useState(mode === "edit");
  const previewContentRef = useRef<HTMLDivElement | null>(null);

  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ArticleFormValues>({
    resolver: zodResolver(articleSchema),
    defaultValues,
  });

  const values = watch();
  const authorName = useMemo(() => {
    const firstName = user?.profile?.firstName ?? "";
    const lastName = user?.profile?.lastName ?? "";
    const fullName = `${firstName} ${lastName}`.trim();
    return fullName || user?.email || "Current User";
  }, [user?.email, user?.profile?.firstName, user?.profile?.lastName]);
  const previewHtml = useMemo(
    () => normalizeKnowledgeBaseHtml(values.content || ""),
    [values.content],
  );

  useEffect(() => {
    if (!showPreview) {
      return;
    }
    const root = previewContentRef.current;
    if (!root) {
      return;
    }

    highlightCodeBlocks(root);
  }, [previewHtml, showPreview]);

  useEffect(() => {
    if (!articleId) {
      return;
    }

    const loadArticle = async () => {
      try {
        setLoadingData(true);
        const article = await knowledgeBaseService.getArticleById(articleId);
        reset({
          title: article.title,
          excerpt: article.excerpt,
          content: article.content,
          category: article.category as ArticleFormValues["category"],
          status: article.status as ArticleFormValues["status"],
          tags: article.tags.join(", "),
        });
        setEditorInitialHtml(article.content);
        setEditorKey((prev) => prev + 1);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load article");
      } finally {
        setLoadingData(false);
      }
    };

    void loadArticle();
  }, [articleId, reset]);

  const onSubmit = async (formValues: ArticleFormValues) => {
    const tags = (formValues.tags || "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    try {
      const payload = {
        title: formValues.title.trim(),
        excerpt: formValues.excerpt.trim(),
        content: formValues.content.trim(),
        category: formValues.category,
        status: formValues.status,
        tags,
      };

      if (mode === "edit" && articleId) {
        await knowledgeBaseService.updateArticle(articleId, payload);
        toast.success("Article updated successfully");
      } else {
        await knowledgeBaseService.createArticle(payload);
        toast.success("Article created successfully");
      }

      router.push("/support/knowledge-base");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : mode === "edit"
            ? "Failed to update article"
            : "Failed to create article";
      const mappedField = mapApiValidationError(message, setError);
      if (mappedField) {
        if (mappedField === "content") {
          setActiveTab("content");
        } else if (mappedField === "tags") {
          setActiveTab("metadata");
        }
        toast.error("Please fix the highlighted field and try again");
      } else {
        toast.error(message);
      }
    }
  };

  const onInvalid = (formErrors: FieldErrors<ArticleFormValues>) => {
    const firstField = Object.keys(formErrors)[0] as
      | keyof ArticleFormValues
      | undefined;
    if (firstField === "tags") {
      setActiveTab("metadata");
    } else if (firstField) {
      setActiveTab("content");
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
        title={mode === "edit" ? "Edit Article" : "Create Article"}
        breadcrumbs={[
          { label: "Support" },
          {
            label: "Knowledge Base",
            onClick: () => router.push("/support/knowledge-base"),
          },
          { label: mode === "edit" ? "Edit" : "Create" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
            disabled: isSubmitting || loadingData,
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
                ? isSubmitting
                  ? "Updating..."
                  : "Update Article"
                : isSubmitting
                  ? "Creating..."
                  : "Create Article",
            icon: Check,
            onClick: handleSubmit(onSubmit, onInvalid),
            variant: "primary",
            disabled: isSubmitting || loadingData,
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
                      Main details about the knowledge base article
                    </p>
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Article Title <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      placeholder="e.g. Getting Started with the Platform"
                      {...register("title")}
                    />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      Clear and descriptive title for search
                    </p>
                    {errors.title?.message && (
                      <p className="text-xs text-red-500 mt-1">{errors.title.message}</p>
                    )}
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Excerpt <span className="text-red-500">*</span>
                    </Label>
                    <Textarea
                      placeholder="Brief summary of the article..."
                      className="min-h-[80px]"
                      {...register("excerpt")}
                    />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      Short description shown in search results
                    </p>
                    {errors.excerpt?.message && (
                      <p className="text-xs text-red-500 mt-1">{errors.excerpt.message}</p>
                    )}
                  </div>
                </div>
              </div>

              <Tabs
                value={activeTab}
                onValueChange={(value) =>
                  setActiveTab(value as "content" | "metadata")
                }
                className="w-full"
              >
                <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none] flex-shrink-0">
                  <TabsTrigger
                    value="content"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
                  >
                    Content
                  </TabsTrigger>
                  <TabsTrigger
                    value="metadata"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
                  >
                    Metadata
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="content" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Article Content <span className="text-red-500">*</span>
                      </Label>
                      <Controller
                        name="content"
                        control={control}
                        render={({ field }) => (
                          <LexicalEditor
                            key={editorKey}
                            initialHtml={editorInitialHtml}
                            onChange={field.onChange}
                            placeholder="Write your article content..."
                          />
                        )}
                      />
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                        {getWordCount(values.content || "")} words
                      </p>
                      {errors.content?.message && (
                        <p className="text-xs text-red-500 mt-1">{errors.content.message}</p>
                      )}
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="metadata" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-4">
                      <div>
                        <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                          Metadata
                        </h3>
                        <p className="text-xs text-gray-600 dark:text-zinc-400">
                          Additional article metadata.
                        </p>
                      </div>

                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Author
                        </Label>
                        <Input value={authorName} disabled />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          Automatically managed from your account
                        </p>
                      </div>

                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Tags
                        </Label>
                        <Input
                          placeholder="e.g. setup, tutorial, basics"
                          {...register("tags")}
                        />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          Comma-separated tags
                        </p>
                        {errors.tags?.message && (
                          <p className="text-xs text-red-500 mt-1">{errors.tags.message}</p>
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
                    Category
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Organize article by topic.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Article Category <span className="text-red-500">*</span>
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
                          {knowledgeBaseCategories.map((category) => (
                            <SelectItem key={category} value={category}>
                              {categoryConfig[category].label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.category?.message && (
                    <p className="text-xs text-red-500 mt-1">{errors.category.message}</p>
                  )}
                </div>
              </div>

              <div className="px-4 py-4">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Status
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Control article visibility.
                  </p>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Publication Status <span className="text-red-500">*</span>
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
                          <SelectItem value="published">Published</SelectItem>
                          <SelectItem value="archived">Archived</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.status?.message && (
                    <p className="text-xs text-red-500 mt-1">{errors.status.message}</p>
                  )}
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mt-2">
                    {values.status === "published" && "Visible to all users"}
                    {values.status === "draft" && "Only visible to admins"}
                    {values.status === "archived" && "Hidden from search"}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="w-[88vw] max-w-[88vw] sm:max-w-[88vw] max-h-[95vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Article Preview</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">
                {values.title || "Article Title"}
              </h1>
              <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
                {values.excerpt || "Article excerpt will appear here..."}
              </p>
              <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-500 mb-6">
                <span>By {authorName}</span>
                {values.tags && (
                  <>
                    <span>|</span>
                    <span>Tags: {values.tags}</span>
                  </>
                )}
              </div>
            </div>

            <div className="border-t border-gray-200 dark:border-zinc-800 pt-4">
              <div className="rounded-md border border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
                <div className={KNOWLEDGE_BASE_RENDER_CLASS}>
                  {values.content ? (
                    <div ref={previewContentRef} dangerouslySetInnerHTML={{ __html: previewHtml }} />
                  ) : (
                    <p className="italic text-gray-500 dark:text-zinc-500">
                      No content yet...
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

