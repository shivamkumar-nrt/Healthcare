"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useTheme } from "@/contexts/ThemeContext";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import {
  Upload,
  ImageIcon,
  Check,
  RotateCcw,
  Info,
  Loader2,
  X,
} from "lucide-react";
import {
  settingsService,
  BrandingSettingsExtended as IBrandingSettings,
} from "@/services/settings.service";
import { toast } from "sonner";
import { MediaManager } from "@/components/admin/ui/MediaManager";
import {
  ACCENT_COLOR_PRESETS,
  BRAND_FALLBACK,
  PRIMARY_COLOR_PRESETS,
  SECONDARY_COLOR_PRESETS,
} from "@/lib/brand-colors";

const toText = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : fallback;

/**
 * The three colours the whole application derives from. Every other shade —
 * hovers, tints, canvases, chips — is mixed from these in `globals.css`, so
 * this form is the single control surface for the app's palette.
 */
const BRAND_COLOR_FIELDS = [
  {
    key: "primaryColor" as const,
    inputId: "primary-color",
    label: "Primary Color",
    hint: "Buttons, links, active states and the main brand surfaces.",
    presets: PRIMARY_COLOR_PRESETS,
  },
  {
    key: "secondaryColor" as const,
    inputId: "secondary-color",
    label: "Secondary Color",
    hint: "Paired with the primary in gradients, progress bars and muted chips.",
    presets: SECONDARY_COLOR_PRESETS,
  },
  {
    key: "accentColor" as const,
    inputId: "accent-color",
    label: "Accent Color",
    hint: "Highlights, amounts and the warm tint behind neutral canvases.",
    presets: ACCENT_COLOR_PRESETS,
  },
];

export function BrandingSettings() {
  const router = useRouter();
  const { activeTab, isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canSettingUpdate = can("setting", "update");
  const {
    setPrimaryColor,
    setSecondaryColor,
    setAccentColor,
    setCurrencySymbol,
  } = useTheme();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [isMediaManagerOpen, setIsMediaManagerOpen] = useState(false);
  const [currentMediaField, setCurrentMediaField] = useState<
    "logoUrl" | "faviconUrl"
  >("logoUrl");

  // State for all settings
  const [settings, setSettings] = useState<IBrandingSettings | null>(null);
  const [formData, setFormData] = useState({
    primaryColor: BRAND_FALLBACK.primary,
    secondaryColor: BRAND_FALLBACK.secondary,
    accentColor: BRAND_FALLBACK.accent,
    appName: "Klinivate",
    tagline: "Admin Dashboard",
    description: "",
    metaTitle: "Klinivate Admin",
    metaDescription: "",
    supportEmail: "support@klinivate.com",
    logoUrl: "",
    faviconUrl: "",
  });

  const fetchSettings = useCallback(async () => {
    try {
      setLoading(true);
      const data = await settingsService.getBrandingSettings();
      setSettings(data);
      setFormData({
        primaryColor: toText(data.primaryColor, BRAND_FALLBACK.primary),
        secondaryColor: toText(data.secondaryColor, BRAND_FALLBACK.secondary),
        accentColor: toText(data.accentColor, BRAND_FALLBACK.accent),
        appName: toText(data.appName, "Klinivate"),
        tagline: toText(data.tagline, "Admin Dashboard"),
        description: toText(data.description),
        metaTitle: toText(data.metaTitle, "Klinivate Admin"),
        metaDescription: toText(data.metaDescription),
        supportEmail: toText(data.supportEmail, "support@klinivate.com"),
        logoUrl: toText(data.logoUrl),
        faviconUrl: toText(data.faviconUrl),
      });
      // Push the saved palette into the theme so the whole app repaints.
      if (data.primaryColor) {
        setPrimaryColor(toText(data.primaryColor, BRAND_FALLBACK.primary));
      }
      if (data.secondaryColor) {
        setSecondaryColor(
          toText(data.secondaryColor, BRAND_FALLBACK.secondary),
        );
      }
      if (data.accentColor) {
        setAccentColor(toText(data.accentColor, BRAND_FALLBACK.accent));
      }
      setCurrencySymbol(toText(data.currencySymbol, "\u20B9"));
    } catch {
      toast.error("Failed to load branding settings");
    } finally {
      setLoading(false);
    }
  }, [setCurrencySymbol, setPrimaryColor, setSecondaryColor, setAccentColor]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  // Handle field change
  const handleChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    // Live preview: the theme rewrites the CSS variables every screen reads,
    // so a colour change is visible before it is saved.
    if (field === "primaryColor") {
      setPrimaryColor(value);
    } else if (field === "secondaryColor") {
      setSecondaryColor(value);
    } else if (field === "accentColor") {
      setAccentColor(value);
    }
  };

  const removeImage = (type: "logoUrl" | "faviconUrl") => {
    setFormData((prev) => ({ ...prev, [type]: "" }));
    toast.success(`${type === "logoUrl" ? "Logo" : "Favicon"} removed`);
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      await settingsService.updateBrandingSettings(formData);
      toast.success("Branding settings saved successfully");
      // Refresh local settings state
      const data = await settingsService.getBrandingSettings();
      setSettings(data);
      setCurrencySymbol(toText(data.currencySymbol, "\u20B9"));
      // The app name, logo, favicon and page title are rendered by the root
      // layout from the server; re-run it so every screen picks up the change
      // without a hard reload.
      router.refresh();
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to save branding settings";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (settings) {
      setFormData({
        primaryColor: toText(settings.primaryColor, BRAND_FALLBACK.primary),
        secondaryColor: toText(
          settings.secondaryColor,
          BRAND_FALLBACK.secondary,
        ),
        accentColor: toText(settings.accentColor, BRAND_FALLBACK.accent),
        appName: toText(settings.appName, "Klinivate"),
        tagline: toText(settings.tagline, "Admin Dashboard"),
        description: toText(settings.description),
        metaTitle: toText(settings.metaTitle, "Klinivate Admin"),
        metaDescription: toText(settings.metaDescription),
        supportEmail: toText(settings.supportEmail, "support@klinivate.com"),
        logoUrl: toText(settings.logoUrl),
        faviconUrl: toText(settings.faviconUrl),
      });
      setPrimaryColor(toText(settings.primaryColor, BRAND_FALLBACK.primary));
      setSecondaryColor(
        toText(settings.secondaryColor, BRAND_FALLBACK.secondary),
      );
      setAccentColor(toText(settings.accentColor, BRAND_FALLBACK.accent));
      setCurrencySymbol(toText(settings.currencySymbol, "\u20B9"));
      toast.info("Settings reverted to last saved state");
    }
  };

  return (
    <>
      <PageHeader
        title={activeTab.label}
        breadcrumbs={[
          {
            label: "Settings",
            onClick: () => console.log("Navigate"),
          },
          { label: activeTab.label },
        ]}
        actions={[
          ...(canSettingUpdate
            ? [
                {
                  label: "Reset",
                  icon: RotateCcw,
                  onClick: handleCancel,
                  variant: "outline" as const,
                  disabled: loading || saving,
                },
                {
                  label: saving ? "Saving..." : "Save Changes",
                  icon: saving ? Loader2 : Check,
                  onClick: handleSave,
                  variant: "primary" as const,
                  disabled: loading || saving,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {loading ? (
        <div className="flex items-center justify-center p-12">
          <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
        </div>
      ) : (
        <div className="px-4 py-4">
          {/* Main Container with Border */}
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
            {/* Brand Assets Section */}
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Brand Assets
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Upload your brand logo and favicon. These will appear across
                  the admin panel and browser tabs.
                </p>
              </div>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  {/* Logo Upload */}
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Logo
                    </Label>
                    <div className="relative border border-gray-200 dark:border-zinc-800 rounded-md overflow-hidden bg-gray-50 dark:bg-zinc-900 h-24">
                      {formData.logoUrl ? (
                        <div className="relative w-full h-full flex items-center justify-center bg-white dark:bg-zinc-950 px-4">
                          <img
                            src={formData.logoUrl}
                            alt="Logo Preview"
                            className="max-h-16 object-contain"
                          />
                          <button
                            disabled={!canSettingUpdate}
                            onClick={() => removeImage("logoUrl")}
                            className="absolute top-1 right-1 p-1 rounded-full bg-red-500 text-white hover:bg-red-600 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <div
                          className="h-full flex flex-col items-center justify-center gap-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          onClick={() => {
                            if (!canSettingUpdate) return;
                            setCurrentMediaField("logoUrl");
                            setIsMediaManagerOpen(true);
                          }}
                        >
                          <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-zinc-800 flex items-center justify-center">
                            <Upload className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-500" />
                          </div>
                          <span className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                            Upload logo
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Favicon Upload */}
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Favicon
                    </Label>
                    <div className="relative border border-gray-200 dark:border-zinc-800 rounded-md overflow-hidden bg-gray-50 dark:bg-zinc-900 h-24">
                      {formData.faviconUrl ? (
                        <div className="relative w-full h-full flex items-center justify-center bg-white dark:bg-zinc-950">
                          <img
                            src={formData.faviconUrl}
                            alt="Favicon Preview"
                            className="w-8 h-8 object-contain"
                          />
                          <button
                            disabled={!canSettingUpdate}
                            onClick={() => removeImage("faviconUrl")}
                            className="absolute top-1 right-1 p-1 rounded-full bg-red-500 text-white hover:bg-red-600 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <div
                          className="h-full flex flex-col items-center justify-center gap-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          onClick={() => {
                            if (!canSettingUpdate) return;
                            setCurrentMediaField("faviconUrl");
                            setIsMediaManagerOpen(true);
                          }}
                        >
                          <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-zinc-800 flex items-center justify-center">
                            <ImageIcon className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-500" />
                          </div>
                          <span className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                            Upload favicon
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Divider */}
            <div className="border-t border-gray-200 dark:border-zinc-800"></div>

            {/* Color Scheme Section */}
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Color Scheme
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Define your brand&apos;s primary color. This will be applied
                  to buttons, links, and other interactive elements throughout
                  the admin panel.
                </p>
              </div>
              <div className="space-y-4">
                <div className="grid md:grid-cols-3 gap-4">
                  {BRAND_COLOR_FIELDS.map((field) => (
                    <div key={field.key}>
                      <Label
                        htmlFor={field.inputId}
                        className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                      >
                        {field.label}
                      </Label>
                      <div className="flex items-center gap-3">
                        <input
                          type="color"
                          value={formData[field.key]}
                          disabled={!canSettingUpdate}
                          aria-label={`${field.label} picker`}
                          className="w-11 h-11 rounded border border-gray-300 cursor-pointer"
                          onChange={(e) =>
                            handleChange(field.key, e.target.value)
                          }
                        />
                        <Input
                          id={field.inputId}
                          value={formData[field.key]}
                          disabled={!canSettingUpdate}
                          onChange={(e) =>
                            handleChange(field.key, e.target.value)
                          }
                          className="flex-1 h-11"
                        />
                      </div>
                      <p className="mt-1.5 text-xs text-gray-600 dark:text-zinc-400">
                        {field.hint}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        {field.presets.map((preset) => (
                          <button
                            key={preset.color}
                            type="button"
                            disabled={!canSettingUpdate}
                            className={`w-8 h-8 rounded border-2 transition-all ${
                              formData[field.key].toLowerCase() ===
                              preset.color.toLowerCase()
                                ? "border-gray-900 dark:border-white"
                                : "border-transparent"
                            }`}
                            style={{ backgroundColor: preset.color }}
                            title={preset.name}
                            aria-label={`${field.label}: ${preset.name}`}
                            onClick={() =>
                              handleChange(field.key, preset.color)
                            }
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Live preview — the same three variables every screen reads,
                    so what shows here is what the app will look like. */}
                <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3">
                  <p className="text-xs font-medium text-gray-900 dark:text-white mb-2">
                    Preview
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="rounded-md px-3 py-1.5 text-xs font-medium text-white"
                      style={{ backgroundColor: formData.primaryColor }}
                    >
                      Primary action
                    </span>
                    <span
                      className="rounded-md px-3 py-1.5 text-xs font-medium text-white"
                      style={{ backgroundColor: formData.secondaryColor }}
                    >
                      Secondary
                    </span>
                    <span
                      className="rounded-md px-3 py-1.5 text-xs font-medium"
                      style={{
                        backgroundColor: formData.accentColor,
                        color: "#3d2f10",
                      }}
                    >
                      Accent
                    </span>
                    <span
                      className="rounded-md px-3 py-1.5 text-xs"
                      style={{
                        background: `linear-gradient(105deg, ${formData.primaryColor}, ${formData.secondaryColor})`,
                        color: "#ffffff",
                      }}
                    >
                      Patient record header
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Divider */}
            <div className="border-t border-gray-200 dark:border-zinc-800"></div>

            {/* Application Details Section */}
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Application Details
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Configure basic information about your application, including
                  name, tagline, and description.
                </p>
              </div>
              <div className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label
                      htmlFor="app-name"
                      className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                    >
                      Application Name
                    </Label>
                    <Input
                      id="appName"
                      value={formData.appName}
                      disabled={!canSettingUpdate}
                      onChange={(e) => handleChange("appName", e.target.value)}
                      placeholder="Your platform name"
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="tagline"
                      className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                    >
                      Tagline
                    </Label>
                    <Input
                      id="tagline"
                      value={formData.tagline}
                      disabled={!canSettingUpdate}
                      onChange={(e) => handleChange("tagline", e.target.value)}
                      placeholder="Admin Dashboard"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <Label
                      htmlFor="description"
                      className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                    >
                      Description
                    </Label>
                    <Textarea
                      id="description"
                      value={formData.description}
                      disabled={!canSettingUpdate}
                      onChange={(e) =>
                        handleChange("description", e.target.value)
                      }
                      className="resize-none h-20"
                      placeholder="A comprehensive admin dashboard for managing your application."
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Divider */}
            <div className="border-t border-gray-200 dark:border-zinc-800"></div>

            {/* SEO & Meta Tags Section */}
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  SEO & Meta Tags
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Optimize your application for search engines by setting custom
                  meta title and description.
                </p>
              </div>
              <div className="space-y-4">
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label
                      htmlFor="meta-title"
                      className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                    >
                      Meta Title
                    </Label>
                    <Input
                      id="browserTitle"
                      value={formData.metaTitle}
                      disabled={!canSettingUpdate}
                      onChange={(e) =>
                        handleChange("metaTitle", e.target.value)
                      }
                      placeholder="e.g. City Hospital Admin"
                    />
                  </div>

                  <div>
                    <Label
                      htmlFor="meta-description"
                      className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                    >
                      Meta Description
                    </Label>
                    <Input
                      id="metaDescription"
                      value={formData.metaDescription}
                      disabled={!canSettingUpdate}
                      onChange={(e) =>
                        handleChange("metaDescription", e.target.value)
                      }
                      placeholder="Manage your application efficiently"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Divider */}
            <div className="border-t border-gray-200 dark:border-zinc-800"></div>

            {/* Support & Contact Section */}
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Support & Contact
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Set the support email address for your application. This will
                  be used for support inquiries and notifications.
                </p>
              </div>
              <div className="space-y-4">
                <div className="grid md:grid-cols-1 gap-4">
                  <div>
                    <Label
                      htmlFor="support-email"
                      className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                    >
                      Support Email
                    </Label>
                    <Input
                      id="supportEmail"
                      type="email"
                      value={formData.supportEmail}
                      disabled={!canSettingUpdate}
                      onChange={(e) =>
                        handleChange("supportEmail", e.target.value)
                      }
                      placeholder="support@yourdomain.com"
                    />
                  </div>
                </div>

                {/* CMS Warning */}
                <div className="flex items-start gap-3 p-3 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 mt-4">
                  <span className="shrink-0 w-4 h-4 mt-0.5 text-blue-600 dark:text-blue-400">
                    <Info className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs text-blue-900 dark:text-blue-300 font-medium mb-0.5">
                      Managing Dynamic Content
                    </p>
                    <p className="text-xs text-blue-700 dark:text-blue-400/80 leading-relaxed">
                      For managing other page content such as hero sections,
                      features, testimonials, and other dynamic content, please
                      use the <span className="font-semibold">CMS Module</span>{" "}
                      in the sidebar.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      <MediaManager
        open={canSettingUpdate && isMediaManagerOpen}
        onClose={() => setIsMediaManagerOpen(false)}
        allowedType="image"
        selectedFileUrl={formData[currentMediaField]}
        onSelect={(file) =>
          setFormData((prev) => ({ ...prev, [currentMediaField]: file.url }))
        }
      />
    </>
  );
}
