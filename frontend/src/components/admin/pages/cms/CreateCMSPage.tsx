"use client";

import { useRouter } from "next/navigation";
import Image from "next/image";
import { useDashboard } from "@/contexts/DashboardContext";
import { useEffect, useState } from "react";
import { Check, RotateCcw, ImagePlus } from "lucide-react";
import { Controller, type FieldErrors, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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
import { MediaManager } from "@/components/admin/ui/MediaManager";
import { cmsPagesService } from "@/services/cms-pages.service";

const cmsPageSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Page title must be at least 2 characters")
    .max(200, "Page title cannot exceed 200 characters"),
  slug: z
    .string()
    .trim()
    .min(2, "Slug must be at least 2 characters")
    .max(200, "Slug cannot exceed 200 characters")
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Slug must use lowercase letters, numbers, and hyphens",
    ),
  metaTitle: z.string().trim().max(60, "Meta title cannot exceed 60 characters"),
  metaDescription: z
    .string()
    .trim()
    .max(160, "Meta description cannot exceed 160 characters"),
  content: z.string().trim().min(2, "Content is required"),
  status: z.enum(["draft", "published"]),
  featuredImage: z.string().trim(),
  ogTitle: z.string().trim().max(60, "OG title cannot exceed 60 characters"),
  ogDescription: z
    .string()
    .trim()
    .max(160, "OG description cannot exceed 160 characters"),
  ogImage: z.string().trim(),
  ogType: z.enum(["website", "article", "blog"]),
  twitterTitle: z
    .string()
    .trim()
    .max(60, "Twitter title cannot exceed 60 characters"),
  twitterDescription: z
    .string()
    .trim()
    .max(160, "Twitter description cannot exceed 160 characters"),
  twitterImage: z.string().trim(),
  twitterCard: z.enum(["summary", "summary_large_image"]),
});

type CmsPageFormValues = z.infer<typeof cmsPageSchema>;

const defaultValues: CmsPageFormValues = {
  title: "",
  slug: "",
  metaTitle: "",
  metaDescription: "",
  content: "",
  status: "draft",
  featuredImage: "",
  ogTitle: "",
  ogDescription: "",
  ogImage: "",
  ogType: "website",
  twitterTitle: "",
  twitterDescription: "",
  twitterImage: "",
  twitterCard: "summary_large_image",
};

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function mapApiValidationError(
  message: string,
  setError: ReturnType<typeof useForm<CmsPageFormValues>>["setError"],
): keyof CmsPageFormValues | null {
  const lowered = message.toLowerCase();
  const mapping: Array<{ needle: string; field: keyof CmsPageFormValues }> = [
    { needle: "title", field: "title" },
    { needle: "slug", field: "slug" },
    { needle: "content", field: "content" },
    { needle: "status", field: "status" },
    { needle: "meta title", field: "metaTitle" },
    { needle: "meta description", field: "metaDescription" },
    { needle: "og title", field: "ogTitle" },
    { needle: "og description", field: "ogDescription" },
    { needle: "og image", field: "ogImage" },
    { needle: "twitter title", field: "twitterTitle" },
    { needle: "twitter description", field: "twitterDescription" },
    { needle: "twitter image", field: "twitterImage" },
  ];

  for (const item of mapping) {
    if (lowered.includes(item.needle)) {
      setError(item.field, { type: "server", message });
      return item.field;
    }
  }

  return null;
}

interface CreateCMSPageProps {
  pageId?: string;
}

export function CreateCMSPage({ pageId }: CreateCMSPageProps) {
  const mode = pageId ? "edit" : "create";
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();

  const [activeTab, setActiveTab] = useState("content");
  const [isMediaManagerOpen, setIsMediaManagerOpen] = useState(false);
  const [currentImageField, setCurrentImageField] = useState<
    "featured" | "og" | "twitter"
  >("featured");
  const [editorKey, setEditorKey] = useState(0);
  const [editorInitialHtml, setEditorInitialHtml] = useState("");
  const [loadingData, setLoadingData] = useState(mode === "edit");

  const {
    register,
    control,
    watch,
    setValue,
    setError,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CmsPageFormValues>({
    resolver: zodResolver(cmsPageSchema),
    defaultValues,
  });

  const values = watch();

  useEffect(() => {
    if (!pageId) {
      return;
    }

    const loadPage = async () => {
      try {
        setLoadingData(true);
        const page = await cmsPagesService.getPageById(pageId);
        reset({
          title: asText(page.title),
          slug: asText(page.slug),
          metaTitle: asText(page.metaTitle),
          metaDescription: asText(page.metaDescription),
          content: asText(page.content),
          status: page.status === "published" ? "published" : "draft",
          featuredImage: asText(page.featuredImage),
          ogTitle: asText(page.ogTitle),
          ogDescription: asText(page.ogDescription),
          ogImage: asText(page.ogImage),
          ogType: (page.ogType as CmsPageFormValues["ogType"]) ?? "website",
          twitterTitle: asText(page.twitterTitle),
          twitterDescription: asText(page.twitterDescription),
          twitterImage: asText(page.twitterImage),
          twitterCard:
            (page.twitterCard as CmsPageFormValues["twitterCard"]) ??
            "summary_large_image",
        });
        setEditorInitialHtml(asText(page.content));
        setEditorKey((prev) => prev + 1);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load page");
        router.push("/cms/pages");
      } finally {
        setLoadingData(false);
      }
    };

    void loadPage();
  }, [pageId, reset, router]);

  const handleReset = () => {
    reset(defaultValues);
    setEditorInitialHtml("");
    setEditorKey((prev) => prev + 1);
  };

  const onSubmit = async (formValues: CmsPageFormValues) => {
    try {
      if (mode === "edit" && pageId) {
        await cmsPagesService.updatePage(pageId, {
          ...formValues,
        });
        toast.success("Page updated successfully");
      } else {
        await cmsPagesService.createPage({
          ...formValues,
        });
        toast.success("Page created successfully");
      }
      router.push("/cms/pages");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : mode === "edit"
            ? "Failed to update CMS page"
            : "Failed to create CMS page";
      const mappedField = mapApiValidationError(message, setError);
      if (
        mappedField === "title" ||
        mappedField === "slug" ||
        mappedField === "content" ||
        mappedField === "status"
      ) {
        setActiveTab("content");
        toast.error("Please fix the highlighted field and try again");
        return;
      }
      if (
        mappedField === "metaTitle" ||
        mappedField === "metaDescription" ||
        mappedField === "ogTitle" ||
        mappedField === "ogDescription" ||
        mappedField === "ogImage" ||
        mappedField === "twitterTitle" ||
        mappedField === "twitterDescription" ||
        mappedField === "twitterImage"
      ) {
        setActiveTab("seo");
        toast.error("Please fix the highlighted field and try again");
        return;
      }
      toast.error(message);
    }
  };

  const onInvalid = (formErrors: FieldErrors<CmsPageFormValues>) => {
    const firstField = Object.keys(formErrors)[0] as
      | keyof CmsPageFormValues
      | undefined;
    if (
      firstField === "content" ||
      firstField === "title" ||
      firstField === "slug" ||
      firstField === "status"
    ) {
      setActiveTab("content");
    } else if (firstField) {
      setActiveTab("seo");
    }
    toast.error("Please fix validation errors before submitting");
  };

  const handleTitleChange = (value: string) => {
    setValue("title", value, { shouldValidate: true, shouldDirty: true });
    setValue(
      "slug",
      value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, ""),
      { shouldValidate: true, shouldDirty: true },
    );
  };

  return (
    <>
      <PageHeader
        title={mode === "edit" ? "Edit Page" : "Create Page"}
        breadcrumbs={[
          {
            label: "CMS",
            onClick: () => undefined,
          },
          {
            label: "Pages",
            onClick: () => router.push("/cms/pages"),
          },
          { label: mode === "edit" ? "Edit Page" : "Create Page" },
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
            label:
              mode === "edit"
                ? isSubmitting
                  ? "Updating..."
                  : "Update Page"
                : isSubmitting
                  ? "Creating..."
                  : "Create Page",
            icon: Check,
            onClick: () => void handleSubmit(onSubmit, onInvalid)(),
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
          <div className="space-y-4">
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Page Title
                    </Label>
                    <Input
                      id="title"
                      placeholder="e.g. About Us"
                      value={values.title}
                      onChange={(e) => handleTitleChange(e.target.value)}
                    />
                    {errors.title && (
                      <p className="text-xs text-red-500 mt-1">{errors.title.message}</p>
                    )}
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      URL Slug
                    </Label>
                    <Input id="slug" placeholder="about-us" {...register("slug")} />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      URL: /{values.slug || "page-slug"}
                    </p>
                    {errors.slug && (
                      <p className="text-xs text-red-500 mt-1">{errors.slug.message}</p>
                    )}
                  </div>
                </div>
              </div>

              <Tabs
                value={activeTab}
                onValueChange={setActiveTab}
                className="w-full"
              >
                <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
                  <TabsTrigger
                    value="content"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
                  >
                    Content
                  </TabsTrigger>
                  <TabsTrigger
                    value="seo"
                    className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
                  >
                    SEO
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="content" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-4">
                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Content
                        </Label>
                        <Controller
                          name="content"
                          control={control}
                          render={({ field }) => (
                            <LexicalEditor
                              key={editorKey}
                              initialHtml={editorInitialHtml}
                              onChange={field.onChange}
                              placeholder="Start writing your page content..."
                            />
                          )}
                        />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          {values.content.split(/\s+/).filter(Boolean).length} words
                        </p>
                        {errors.content && (
                          <p className="text-xs text-red-500 mt-1">
                            {errors.content.message}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="seo" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-6">
                      <div className="space-y-4">
                        <div>
                          <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                            Basic SEO
                          </h3>
                          <p className="text-xs text-gray-600 dark:text-zinc-400">
                            Essential meta tags for search engines
                          </p>
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Meta Title
                          </Label>
                          <Input
                            id="metaTitle"
                            placeholder="About Us - Company Name"
                            {...register("metaTitle")}
                          />
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                            {values.metaTitle.length}/60 characters
                          </p>
                          {errors.metaTitle && (
                            <p className="text-xs text-red-500 mt-1">
                              {errors.metaTitle.message}
                            </p>
                          )}
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Meta Description
                          </Label>
                          <Textarea
                            id="metaDescription"
                            placeholder="Brief description for search engines..."
                            {...register("metaDescription")}
                            className="min-h-[100px] resize-none"
                          />
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                            {values.metaDescription.length}/160 characters
                          </p>
                          {errors.metaDescription && (
                            <p className="text-xs text-red-500 mt-1">
                              {errors.metaDescription.message}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="border-t border-gray-200 dark:border-zinc-800" />

                      <div className="space-y-4">
                        <div>
                          <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                            Open Graph (Facebook)
                          </h3>
                          <p className="text-xs text-gray-600 dark:text-zinc-400">
                            Control how your page appears when shared on Facebook
                          </p>
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            OG Title
                          </Label>
                          <Input
                            placeholder="Leave blank to use Meta Title"
                            {...register("ogTitle")}
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            OG Description
                          </Label>
                          <Textarea
                            placeholder="Leave blank to use Meta Description"
                            {...register("ogDescription")}
                            className="min-h-[80px] resize-none"
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            OG Image
                          </Label>
                          {values.ogImage ? (
                            <div className="relative rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 group">
                              <Image
                                src={values.ogImage}
                                alt="OG Preview"
                                width={1200}
                                height={630}
                                className="w-full h-32 object-cover"
                              />
                              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="bg-white/90 hover:bg-white text-black"
                                  onClick={() => {
                                    setIsMediaManagerOpen(true);
                                    setCurrentImageField("og");
                                  }}
                                >
                                  <ImagePlus className="h-4 w-4 mr-2" />
                                  Change
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="bg-white/90 hover:bg-white text-black"
                                  onClick={() => setValue("ogImage", "")}
                                >
                                  Remove
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="outline"
                              className="w-full h-24 border-dashed border-2"
                              onClick={() => {
                                setIsMediaManagerOpen(true);
                                setCurrentImageField("og");
                              }}
                            >
                              <div className="flex flex-col items-center gap-2">
                                <ImagePlus className="h-6 w-6 text-gray-400" />
                                <span className="text-xs text-gray-600 dark:text-zinc-400">
                                  Select OG Image (1200x630px recommended)
                                </span>
                              </div>
                            </Button>
                          )}
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            OG Type
                          </Label>
                          <Controller
                            name="ogType"
                            control={control}
                            render={({ field }) => (
                              <Select value={field.value} onValueChange={field.onChange}>
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="website">Website</SelectItem>
                                  <SelectItem value="article">Article</SelectItem>
                                  <SelectItem value="blog">Blog</SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                          />
                        </div>
                      </div>

                      <div className="border-t border-gray-200 dark:border-zinc-800" />

                      <div className="space-y-4">
                        <div>
                          <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                            Twitter Card
                          </h3>
                          <p className="text-xs text-gray-600 dark:text-zinc-400">
                            Control how your page appears when shared on Twitter/X
                          </p>
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Card Type
                          </Label>
                          <Controller
                            name="twitterCard"
                            control={control}
                            render={({ field }) => (
                              <Select value={field.value} onValueChange={field.onChange}>
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="summary">Summary</SelectItem>
                                  <SelectItem value="summary_large_image">
                                    Summary Large Image
                                  </SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Twitter Title
                          </Label>
                          <Input
                            placeholder="Leave blank to use OG Title or Meta Title"
                            {...register("twitterTitle")}
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Twitter Description
                          </Label>
                          <Textarea
                            placeholder="Leave blank to use OG Description or Meta Description"
                            {...register("twitterDescription")}
                            className="min-h-[80px] resize-none"
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Twitter Image
                          </Label>
                          {values.twitterImage ? (
                            <div className="relative rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 group">
                              <Image
                                src={values.twitterImage}
                                alt="Twitter Preview"
                                width={1200}
                                height={675}
                                className="w-full h-32 object-cover"
                              />
                              <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="bg-white/90 hover:bg-white text-black"
                                  onClick={() => {
                                    setIsMediaManagerOpen(true);
                                    setCurrentImageField("twitter");
                                  }}
                                >
                                  <ImagePlus className="h-4 w-4 mr-2" />
                                  Change
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="bg-white/90 hover:bg-white text-black"
                                  onClick={() => setValue("twitterImage", "")}
                                >
                                  Remove
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="outline"
                              className="w-full h-24 border-dashed border-2"
                              onClick={() => {
                                setIsMediaManagerOpen(true);
                                setCurrentImageField("twitter");
                              }}
                            >
                              <div className="flex flex-col items-center gap-2">
                                <ImagePlus className="h-6 w-6 text-gray-400" />
                                <span className="text-xs text-gray-600 dark:text-zinc-400">
                                  Select Twitter Image (1200x675px recommended)
                                </span>
                              </div>
                            </Button>
                          )}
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
                    Control page visibility.
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Page Status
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
                          </SelectContent>
                        </Select>
                      )}
                    />
                  </div>
                </div>
              </div>

              <div className="px-4 py-4">
                <div className="mb-4">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Featured Image
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Add a cover image.
                  </p>
                </div>
                <div className="space-y-4">
                  {values.featuredImage ? (
                    <div className="relative rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 group">
                      <Image
                        src={values.featuredImage}
                        alt="Featured"
                        width={800}
                        height={420}
                        className="w-full h-40 object-cover"
                      />
                      <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="bg-white/90 hover:bg-white text-black"
                          onClick={() => {
                            setIsMediaManagerOpen(true);
                            setCurrentImageField("featured");
                          }}
                        >
                          <ImagePlus className="h-4 w-4 mr-2" />
                          Change
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="bg-white/90 hover:bg-white text-black"
                          onClick={() => setValue("featuredImage", "")}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      className="w-full h-32 border-dashed border-2"
                      onClick={() => {
                        setIsMediaManagerOpen(true);
                        setCurrentImageField("featured");
                      }}
                    >
                      <div className="flex flex-col items-center gap-2">
                        <ImagePlus className="h-8 w-8 text-gray-400" />
                        <span className="text-sm text-gray-600 dark:text-zinc-400">
                          Select Image
                        </span>
                      </div>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <MediaManager
        open={isMediaManagerOpen}
        onClose={() => setIsMediaManagerOpen(false)}
        allowedType="image"
        uploadPurpose="cms"
        onSelect={(file) => {
          switch (currentImageField) {
            case "featured":
              setValue("featuredImage", file.url, { shouldDirty: true });
              break;
            case "og":
              setValue("ogImage", file.url, { shouldDirty: true });
              break;
            case "twitter":
              setValue("twitterImage", file.url, { shouldDirty: true });
              break;
            default:
              break;
          }
        }}
        selectedFileUrl={
          currentImageField === "featured"
            ? values.featuredImage
            : currentImageField === "og"
              ? values.ogImage
              : values.twitterImage
        }
      />
    </>
  );
}
