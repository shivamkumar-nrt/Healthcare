"use client";

 
// @ts-nocheck
import { useState } from "react";
import Image from "next/image";
import { Check, RotateCcw, ImagePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { LexicalEditor } from "@/components/tenant/features/cms/components/LexicalEditor";
import { MediaManager } from "@/components/tenant/features/cms/components/MediaManager";

export function TenantCreateCMSPage() { const { isHeaderPinned, setIsHeaderPinned , navigateTo } = useTenantDashboardContext();

  const [activeTab, setActiveTab] = useState("content");
  const [isMediaManagerOpen, setIsMediaManagerOpen] = useState(false);
  const [currentImageField, setCurrentImageField] = useState<
    "featured" | "og" | "twitter"
  >("featured");

  const [formData, setFormData] = useState({ title: "",
    slug: "",
    metaTitle: "",
    metaDescription: "",
    content: "",
    status: "draft",
    featuredImage: "",
    // Open Graph
    ogTitle: "",
    ogDescription: "",
    ogImage: "",
    ogType: "website",
    // Twitter Card
    twitterTitle: "",
    twitterDescription: "",
    twitterImage: "",
    twitterCard: "summary_large_image",
  });

  const handleReset = () => { setFormData({ title: "",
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
    });
  };

  const handleSubmit = () => { console.log("Form submitted:", formData);
    navigateTo("/cms/pages");
  };

  // Auto-generate slug from title
  const handleTitleChange = (value: string) => { setFormData({ ...formData,
      title: value,
      slug: value
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, ""),
    });
  };

  return (
    <>
      {/* Header */}
      <PageHeader
        title="Create Page"
        breadcrumbs={[
          { label: "CMS",
            onClick: () => console.log("Navigate to CMS"),
          },
          { label: "Pages",
            onClick: () => navigateTo("/cms/pages"),
          },
          { label: "Create Page" },
        ]}
        actions={[
          { label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
          },
          { label: "Create Page",
            icon: Check,
            onClick: handleSubmit,
            variant: "primary",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {/* Form Content */}
      <div className="px-4 py-4">
        {/* Two Column Layout: Main Content + Right Sidebar */}
        <div className="grid lg:grid-cols-[1fr_320px] gap-4">
          {/* Left Column - Main Content */}
          <div className="space-y-4">
            {/* Main Content Panel - Single Card with Tabs */}
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
              {/* Title & Slug Section */}
              <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
                <div className="grid md:grid-cols-2 gap-4">
                  {/* Page Title */}
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Page Title
                    </Label>
                    <Input
                      id="title"
                      placeholder="e.g. About Us"
                      value={formData.title}
                      onChange={(e) => handleTitleChange(e.target.value)}
                    />
                  </div>

                  {/* URL Slug */}
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      URL Slug
                    </Label>
                    <Input
                      id="slug"
                      placeholder="about-us"
                      value={formData.slug}
                      onChange={(e) =>
                        setFormData({ ...formData,
                          slug: e.target.value,
                        })
                      }
                    />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                      URL: /{formData.slug || "page-slug"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Tabs Section */}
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

                {/* Content Tab */}
                <TabsContent value="content" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-4">
                      <div>
                        <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                          Content
                        </Label>
                        <LexicalEditor
                          onChange={(value) =>
                            setFormData({ ...formData,
                              content: value,
                            })
                          }
                          placeholder="Start writing your page content..."
                        />
                        <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                          { formData.content.split(/\s+/).filter(Boolean)
                              .length
                          }{" "}
                          words
                        </p>
                      </div>
                    </div>
                  </div>
                </TabsContent>

                {/* SEO Tab */}
                <TabsContent value="seo" className="mt-0 p-0">
                  <div className="px-4 md:px-6 py-4 md:py-6">
                    <div className="space-y-6">
                      {/* Basic SEO Section */}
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
                            value={formData.metaTitle}
                            onChange={(e) =>
                              setFormData({ ...formData,
                                metaTitle: e.target.value,
                              })
                            }
                          />
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                            {formData.metaTitle.length}/60 characters
                          </p>
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Meta Description
                          </Label>
                          <Textarea
                            id="metaDescription"
                            placeholder="Brief description for search engines..."
                            value={formData.metaDescription}
                            onChange={(e) =>
                              setFormData({ ...formData,
                                metaDescription: e.target.value,
                              })
                            }
                            className="min-h-[100px] resize-none"
                          />
                          <p className="text-xs text-gray-500 dark:text-zinc-500 mt-1">
                            {formData.metaDescription.length}/160 characters
                          </p>
                        </div>
                      </div>

                      <div className="border-t border-gray-200 dark:border-zinc-800" />

                      {/* Open Graph Section */}
                      <div className="space-y-4">
                        <div>
                          <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                            Open Graph (Facebook)
                          </h3>
                          <p className="text-xs text-gray-600 dark:text-zinc-400">
                            Control how your page appears when shared on
                            Facebook
                          </p>
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            OG Title
                          </Label>
                          <Input
                            placeholder="Leave blank to use Meta Title"
                            value={formData.ogTitle}
                            onChange={(e) =>
                              setFormData({ ...formData,
                                ogTitle: e.target.value,
                              })
                            }
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            OG Description
                          </Label>
                          <Textarea
                            placeholder="Leave blank to use Meta Description"
                            value={formData.ogDescription}
                            onChange={(e) =>
                              setFormData({ ...formData,
                                ogDescription: e.target.value,
                              })
                            }
                            className="min-h-[80px] resize-none"
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            OG Image
                          </Label>
                          {formData.ogImage ? (
                            <div className="relative rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 group">
                              <Image
                                src={formData.ogImage}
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
                                  onClick={() => { setIsMediaManagerOpen(true);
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
                                  onClick={() =>
                                    setFormData({ ...formData,
                                      ogImage: "",
                                    })
                                  }
                                >
                                  Remove
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="outline"
                              className="w-full h-24 border-dashed border-2"
                              onClick={() => { setIsMediaManagerOpen(true);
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
                          <Select
                            value={formData.ogType}
                            onValueChange={(value) =>
                              setFormData({ ...formData,
                                ogType: value,
                              })
                            }
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="website">Website</SelectItem>
                              <SelectItem value="article">Article</SelectItem>
                              <SelectItem value="blog">Blog</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="border-t border-gray-200 dark:border-zinc-800" />

                      {/* Twitter Card Section */}
                      <div className="space-y-4">
                        <div>
                          <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                            Twitter Card
                          </h3>
                          <p className="text-xs text-gray-600 dark:text-zinc-400">
                            Control how your page appears when shared on
                            Twitter/X
                          </p>
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Card Type
                          </Label>
                          <Select
                            value={formData.twitterCard}
                            onValueChange={(value) =>
                              setFormData({ ...formData,
                                twitterCard: value,
                              })
                            }
                          >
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
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Twitter Title
                          </Label>
                          <Input
                            placeholder="Leave blank to use OG Title or Meta Title"
                            value={formData.twitterTitle}
                            onChange={(e) =>
                              setFormData({ ...formData,
                                twitterTitle: e.target.value,
                              })
                            }
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Twitter Description
                          </Label>
                          <Textarea
                            placeholder="Leave blank to use OG Description or Meta Description"
                            value={formData.twitterDescription}
                            onChange={(e) =>
                              setFormData({ ...formData,
                                twitterDescription: e.target.value,
                              })
                            }
                            className="min-h-[80px] resize-none"
                          />
                        </div>

                        <div>
                          <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                            Twitter Image
                          </Label>
                          {formData.twitterImage ? (
                            <div className="relative rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 group">
                              <Image
                                src={formData.twitterImage}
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
                                  onClick={() => { setIsMediaManagerOpen(true);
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
                                  onClick={() =>
                                    setFormData({ ...formData,
                                      twitterImage: "",
                                    })
                                  }
                                >
                                  Remove
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <Button
                              variant="outline"
                              className="w-full h-24 border-dashed border-2"
                              onClick={() => { setIsMediaManagerOpen(true);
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

          {/* Right Column - Sidebar */}
          <div className="space-y-4">
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
              {/* Status & Publishing */}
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
                    <Select
                      value={formData.status}
                      onValueChange={(value) =>
                        setFormData({ ...formData,
                          status: value,
                        })
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="draft">Draft</SelectItem>
                        <SelectItem value="published">Published</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>

              {/* Featured Image */}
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
                  {formData.featuredImage ? (
                    <div className="relative rounded-lg overflow-hidden border border-gray-200 dark:border-zinc-800 group">
                      <Image
                        src={formData.featuredImage}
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
                          onClick={() => { setIsMediaManagerOpen(true);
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
                          onClick={() =>
                            setFormData({ ...formData,
                              featuredImage: "",
                            })
                          }
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      className="w-full h-32 border-dashed border-2"
                      onClick={() => { setIsMediaManagerOpen(true);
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

      {/* Media Manager Modal */}
      <MediaManager
        open={isMediaManagerOpen}
        onClose={() => setIsMediaManagerOpen(false)}
        onSelect={(file) => { console.log("Selected file:", file);
          setFormData((prev) => { switch (currentImageField) { case "featured":
                return { ...prev, featuredImage: file.url };
              case "og":
                return { ...prev, ogImage: file.url };
              case "twitter":
                return { ...prev, twitterImage: file.url };
              default:
                return prev;
            }
          });
        }}
        selectedFileUrl={ currentImageField === "featured"
            ? formData.featuredImage
            : currentImageField === "og"
              ? formData.ogImage
              : formData.twitterImage
        }
      />
    </>
  );
}








