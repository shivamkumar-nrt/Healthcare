"use client";

/* eslint-disable react/no-unescaped-entities */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { MediaManager } from "@/components/tenant/features/settings/components/MediaManager";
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
import {
  Check,
  Columns2,
  Image as ImageGlyph,
  ImageIcon,
  Info,
  LayoutDashboard,
  SlidersHorizontal,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import {
  FILTER_PANEL_PREFERENCE_KEY,
  readFilterPanelPreference,
  writeFilterPanelPreference,
} from "@/components/tenant/dashboard/header-pin-preferences";
import {
  settingsService,
  type GeneralSettings,
  type UpdateGeneralSettingsDto,
} from "@/services/settings.service";
import {
  TENANT_PHONE_CURRENCY_EVENT,
  TENANT_PHONE_CURRENCY_STORAGE_KEY,
} from "@/hooks/use-tenant-phone-currency";
import {
  formatPhoneForInput,
  isOptionalPhoneValidForCurrency,
  normalizeOptionalPhoneForApi,
} from "@/lib/phone-format";
import { useTheme } from "@/contexts/ThemeContext";
import {
  ACCENT_COLOR_PRESETS,
  BRAND_FALLBACK,
  PRIMARY_COLOR_PRESETS,
  SECONDARY_COLOR_PRESETS,
} from "@/lib/brand-colors";
import { TaxRatesSettings } from "./TaxRatesSettings";
import { MenuVisibilitySettings } from "./MenuVisibilitySettings";

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}){1,2}$/;

/**
 * The three colours the clinic's whole desk derives from — the same set the
 * platform admin's Branding tab edits. Every other shade is mixed from these
 * in `globals.css`.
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

type BrandColorKey = (typeof BRAND_COLOR_FIELDS)[number]["key"];

const generalSettingsSchema = z.object({
  clinicName: z.string().trim().min(1, "Clinic name is required").max(150),
  tagline: z.string().trim().max(160).optional().or(z.literal("")),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  primaryColor: z.string().regex(HEX_COLOR, "Enter a valid hex color"),
  secondaryColor: z.string().regex(HEX_COLOR, "Enter a valid hex color"),
  accentColor: z.string().regex(HEX_COLOR, "Enter a valid hex color"),
  logoUrl: z.string().optional().or(z.literal("")),
  faviconUrl: z.string().optional().or(z.literal("")),
  phoneNumber: z.string().trim().max(40).optional().or(z.literal("")),
  emailAddress: z.string().trim().email("Enter a valid email address"),
  website: z
    .string()
    .trim()
    .url("Enter a valid website URL")
    .optional()
    .or(z.literal("")),
  timezone: z.string().trim().min(1, "Timezone is required"),
  language: z.string().trim().min(1, "Language is required"),
  currency: z.string().trim().min(1, "Currency is required").max(8),
  dateFormat: z.string().trim().min(1, "Date format is required").max(40),
});

type GeneralSettingsFormValues = z.infer<typeof generalSettingsSchema>;
type ImageSelection = { url: string; name: string } | null;

const emptyValues: GeneralSettingsFormValues = {
  clinicName: "",
  tagline: "",
  description: "",
  primaryColor: BRAND_FALLBACK.primary,
  secondaryColor: BRAND_FALLBACK.secondary,
  accentColor: BRAND_FALLBACK.accent,
  logoUrl: "",
  faviconUrl: "",
  phoneNumber: "",
  emailAddress: "",
  website: "",
  timezone: "Asia/Kolkata",
  language: "en",
  currency: "INR",
  dateFormat: "MM/DD/YYYY",
};

function toFormValues(settings: GeneralSettings): GeneralSettingsFormValues {
  return {
    clinicName: settings.clinicName || "",
    tagline: settings.tagline || "",
    description: settings.description || "",
    primaryColor: settings.primaryColor || BRAND_FALLBACK.primary,
    secondaryColor: settings.secondaryColor || BRAND_FALLBACK.secondary,
    accentColor: settings.accentColor || BRAND_FALLBACK.accent,
    logoUrl: settings.logoUrl || "",
    faviconUrl: settings.faviconUrl || "",
    phoneNumber: formatPhoneForInput(settings.phoneNumber),
    emailAddress: settings.emailAddress || "",
    website: settings.website || "",
    timezone: settings.timezone || "Asia/Kolkata",
    language: settings.language || "en",
    currency: settings.currency || "INR",
    dateFormat: settings.dateFormat || "MM/DD/YYYY",
  };
}

function toPayload(
  values: GeneralSettingsFormValues,
): UpdateGeneralSettingsDto {
  const tagline = values.tagline?.trim() ?? "";
  const description = values.description?.trim() ?? "";
  const phoneNumber = normalizeOptionalPhoneForApi(
    values.phoneNumber,
    values.currency,
  );
  const website = values.website?.trim() ?? "";

  return {
    clinicName: values.clinicName.trim(),
    tagline: tagline || undefined,
    description: description || undefined,
    primaryColor: values.primaryColor,
    secondaryColor: values.secondaryColor,
    accentColor: values.accentColor,
    logoUrl: values.logoUrl || "",
    faviconUrl: values.faviconUrl || "",
    phoneNumber,
    emailAddress: values.emailAddress.trim(),
    website: website || undefined,
    timezone: values.timezone,
    language: values.language,
    currency: values.currency.toUpperCase(),
    dateFormat: values.dateFormat,
  };
}

function toImageSelection(url: string | null | undefined): ImageSelection {
  if (!url) {
    return null;
  }

  const parts = url.split("/");
  const name = parts[parts.length - 1] || "asset";
  return { url, name };
}

function mapServerError(
  message: string,
  setError: ReturnType<typeof useForm<GeneralSettingsFormValues>>["setError"],
): boolean {
  const lowered = message.toLowerCase();

  if (lowered.includes("clinic") || lowered.includes("app name")) {
    setError("clinicName", { type: "server", message });
    return true;
  }
  if (lowered.includes("tagline")) {
    setError("tagline", { type: "server", message });
    return true;
  }
  if (lowered.includes("description")) {
    setError("description", { type: "server", message });
    return true;
  }
  if (lowered.includes("secondary")) {
    setError("secondaryColor", { type: "server", message });
    return true;
  }
  if (lowered.includes("accent")) {
    setError("accentColor", { type: "server", message });
    return true;
  }
  if (lowered.includes("color")) {
    setError("primaryColor", { type: "server", message });
    return true;
  }
  if (lowered.includes("phone")) {
    setError("phoneNumber", { type: "server", message });
    return true;
  }
  if (lowered.includes("email")) {
    setError("emailAddress", { type: "server", message });
    return true;
  }
  if (lowered.includes("website") || lowered.includes("url")) {
    setError("website", { type: "server", message });
    return true;
  }
  if (lowered.includes("timezone")) {
    setError("timezone", { type: "server", message });
    return true;
  }
  if (lowered.includes("language")) {
    setError("language", { type: "server", message });
    return true;
  }
  if (lowered.includes("currency")) {
    setError("currency", { type: "server", message });
    return true;
  }
  if (lowered.includes("date format")) {
    setError("dateFormat", { type: "server", message });
    return true;
  }

  return false;
}

export function TenantGeneralSettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  // Saving needs the settings update permission; without it the page is
  // read-only, so the Reset / Save buttons are hidden.
  const { can } = useAuth();
  const canUpdateSettings = can("settings.general", "update");
  // Menu Visibility has its own permission, ticked under General Settings in
  // the role editor: shown when the role holds both reads (a doctor without it
  // used to get "Permission denied"), editable with Menu Visibility update.
  const canManageMenus =
    can("settings.general", "read") && can("settings.menu-visibility", "read");
  const canEditMenus = can("settings.menu-visibility", "update");
  const router = useRouter();
  const { setPrimaryColor, setSecondaryColor, setAccentColor } = useTheme();
  const [loading, setLoading] = useState(true);
  const [savedSettings, setSavedSettings] = useState<GeneralSettings | null>(
    null,
  );
  const [isMediaManagerOpen, setIsMediaManagerOpen] = useState(false);
  const [currentImageField, setCurrentImageField] = useState<
    "logo" | "favicon"
  >("logo");
  const [selectedLogo, setSelectedLogo] = useState<ImageSelection>(null);
  const [selectedFavicon, setSelectedFavicon] = useState<ImageSelection>(null);

  const {
    register,
    control,
    watch,
    handleSubmit,
    reset,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<GeneralSettingsFormValues>({
    resolver: zodResolver(generalSettingsSchema),
    defaultValues: emptyValues,
  });

  const brandColors: Record<BrandColorKey, string> = {
    primaryColor: watch("primaryColor"),
    secondaryColor: watch("secondaryColor"),
    accentColor: watch("accentColor"),
  };
  const phoneCurrency = watch("currency");
  const phoneNumberRegister = register("phoneNumber", {
    onChange: (event) => {
      event.target.value = formatPhoneForInput(
        event.target.value,
        phoneCurrency,
      );
    },
  });

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const data = await settingsService.getGeneralSettings();
        setSavedSettings(data);
        setSelectedLogo(toImageSelection(data.logoUrl));
        setSelectedFavicon(toImageSelection(data.faviconUrl));
        reset(toFormValues(data));
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load general settings",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [reset]);

  /**
   * Pushes a palette into the theme, which rewrites the CSS variables every
   * screen reads — so a colour shows across the desk before it is saved.
   * Half-typed hex values are skipped rather than painted.
   */
  const applyPalette = (palette: Partial<Record<BrandColorKey, string>>) => {
    const setters: Record<BrandColorKey, (color: string) => void> = {
      primaryColor: setPrimaryColor,
      secondaryColor: setSecondaryColor,
      accentColor: setAccentColor,
    };
    (Object.keys(palette) as BrandColorKey[]).forEach((key) => {
      const color = palette[key];
      if (color && HEX_COLOR.test(color)) {
        setters[key](color);
      }
    });
  };

  // Colours are previewed live across the desk, so leaving the page without
  // saving must put the saved palette back rather than keep the unsaved one.
  const savedPaletteRef = useRef<GeneralSettingsFormValues | null>(null);
  savedPaletteRef.current = savedSettings ? toFormValues(savedSettings) : null;
  const applyPaletteRef = useRef(applyPalette);
  applyPaletteRef.current = applyPalette;
  useEffect(
    () => () => {
      if (savedPaletteRef.current) {
        applyPaletteRef.current(savedPaletteRef.current);
      }
    },
    [],
  );

  const handleBrandColorChange = (key: BrandColorKey, color: string) => {
    setValue(key, color, {
      shouldDirty: true,
      shouldValidate: true,
    });
    applyPalette({ [key]: color });
  };

  const handleReset = () => {
    if (!savedSettings) {
      reset(emptyValues);
      setSelectedLogo(null);
      setSelectedFavicon(null);
      return;
    }

    const savedValues = toFormValues(savedSettings);
    reset(savedValues);
    applyPalette(savedValues);
    setSelectedLogo(toImageSelection(savedSettings.logoUrl));
    setSelectedFavicon(toImageSelection(savedSettings.faviconUrl));
  };

  const onSubmit = async (values: GeneralSettingsFormValues) => {
    if (!isOptionalPhoneValidForCurrency(values.phoneNumber, values.currency)) {
      setError("phoneNumber", {
        type: "manual",
        message: "Enter a valid phone number",
      });
      toast.error("Enter a valid phone number");
      return;
    }

    try {
      const updated = await settingsService.updateGeneralSettings(
        toPayload(values),
      );
      setSavedSettings(updated);
      setSelectedLogo(toImageSelection(updated.logoUrl));
      setSelectedFavicon(toImageSelection(updated.faviconUrl));
      const updatedValues = toFormValues(updated);
      reset(updatedValues);
      applyPalette(updatedValues);
      const nextCurrency =
        updated.currency?.toUpperCase() === "USD" ? "USD" : "INR";
      try {
        window.localStorage.setItem(
          TENANT_PHONE_CURRENCY_STORAGE_KEY,
          nextCurrency,
        );
      } catch {}
      window.dispatchEvent(
        new CustomEvent(TENANT_PHONE_CURRENCY_EVENT, {
          detail: nextCurrency,
        }),
      );
      // The logo, favicon, clinic name and palette are read once by the root
      // layout and handed to every screen through the theme context, so without
      // this the desk would keep showing the old brand until a hard reload.
      router.refresh();
      toast.success("General settings updated successfully");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to save general settings";
      if (!mapServerError(message, setError)) {
        toast.error(message);
      }
    }
  };

  const handleRemoveImage = (field: "logoUrl" | "faviconUrl") => {
    setValue(field, "", { shouldDirty: true, shouldValidate: true });
    if (field === "logoUrl") {
      setSelectedLogo(null);
    } else {
      setSelectedFavicon(null);
    }
  };

  if (loading) {
    return (
      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-6">
          <p className="text-sm text-gray-600 dark:text-zinc-400">
            Loading general settings...
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        title={activeTab?.label || "General"}
        breadcrumbs={[
          { label: "Settings", onClick: () => undefined },
          { label: activeTab?.label || "General" },
        ]}
        actions={[
          ...(canUpdateSettings
            ? [
              {
                label: "Reset",
                icon: RotateCcw,
                onClick: handleReset,
                variant: "outline" as const,
                disabled: isSubmitting,
              },
              {
                label: "Save Changes",
                icon: Check,
                onClick: handleSubmit(onSubmit),
                variant: "primary" as const,
                disabled: isSubmitting,
              },
            ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <form onSubmit={handleSubmit(onSubmit)} className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Brand Assets
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Upload your clinic logo and favicon. These will appear on your
                tenant dashboard and patient portal.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Clinic Logo
                  </Label>
                  <div className="relative border border-gray-200 dark:border-zinc-800 rounded-md overflow-hidden bg-gray-50 dark:bg-zinc-900">
                    {selectedLogo ? (
                      <div className="h-24 relative group">
                        <img
                          src={selectedLogo.url}
                          alt={selectedLogo.name}
                          className="w-full h-full object-contain p-2"
                        />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-all flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[0.625rem] bg-white/90 hover:bg-white text-gray-900"
                            onClick={() => {
                              setCurrentImageField("logo");
                              setIsMediaManagerOpen(true);
                            }}
                          >
                            <ImageGlyph className="w-3 h-3 mr-1" />
                            Change
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[0.625rem] bg-white/90 hover:bg-white text-red-600"
                            onClick={() => handleRemoveImage("logoUrl")}
                          >
                            <X className="w-3 h-3 mr-1" />
                            Remove
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="w-full h-24 flex flex-col items-center justify-center gap-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        onClick={() => {
                          setCurrentImageField("logo");
                          setIsMediaManagerOpen(true);
                        }}
                      >
                        <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-zinc-800 flex items-center justify-center">
                          <Upload className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-500" />
                        </div>
                        <span className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                          Upload logo
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Favicon
                  </Label>
                  <div className="relative border border-gray-200 dark:border-zinc-800 rounded-md overflow-hidden bg-gray-50 dark:bg-zinc-900">
                    {selectedFavicon ? (
                      <div className="h-24 relative group">
                        <img
                          src={selectedFavicon.url}
                          alt={selectedFavicon.name}
                          className="w-full h-full object-contain p-2"
                        />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-all flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[0.625rem] bg-white/90 hover:bg-white text-gray-900"
                            onClick={() => {
                              setCurrentImageField("favicon");
                              setIsMediaManagerOpen(true);
                            }}
                          >
                            <ImageGlyph className="w-3 h-3 mr-1" />
                            Change
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 text-[0.625rem] bg-white/90 hover:bg-white text-red-600"
                            onClick={() => handleRemoveImage("faviconUrl")}
                          >
                            <X className="w-3 h-3 mr-1" />
                            Remove
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="w-full h-24 flex flex-col items-center justify-center gap-1.5 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                        onClick={() => {
                          setCurrentImageField("favicon");
                          setIsMediaManagerOpen(true);
                        }}
                      >
                        <div className="w-8 h-8 rounded-full bg-gray-200 dark:bg-zinc-800 flex items-center justify-center">
                          <ImageIcon className="w-3.5 h-3.5 text-gray-500 dark:text-zinc-500" />
                        </div>
                        <span className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                          Upload favicon
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Color Scheme
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Define your clinic's brand colors. They are applied to buttons,
                links, and other interactive elements across your dashboard and
                patient portal.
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
                        value={brandColors[field.key]}
                        aria-label={`${field.label} picker`}
                        className="w-11 h-11 rounded border border-gray-300 cursor-pointer"
                        onChange={(e) =>
                          handleBrandColorChange(field.key, e.target.value)
                        }
                      />
                      <Input
                        id={field.inputId}
                        {...register(field.key)}
                        value={brandColors[field.key]}
                        onChange={(e) =>
                          handleBrandColorChange(field.key, e.target.value)
                        }
                        className="flex-1 h-11"
                      />
                    </div>
                    {errors[field.key] ? (
                      <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                        {errors[field.key]?.message}
                      </p>
                    ) : (
                      <p className="mt-1.5 text-xs text-gray-600 dark:text-zinc-400">
                        {field.hint}
                      </p>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      {field.presets.map((preset) => (
                        <button
                          key={preset.color}
                          type="button"
                          className={`w-8 h-8 rounded border-2 transition-all ${
                            brandColors[field.key].toLowerCase() ===
                            preset.color.toLowerCase()
                              ? "border-gray-900 dark:border-white"
                              : "border-transparent"
                          }`}
                          style={{ backgroundColor: preset.color }}
                          title={preset.name}
                          aria-label={`${field.label}: ${preset.name}`}
                          onClick={() =>
                            handleBrandColorChange(field.key, preset.color)
                          }
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Live preview — the same three variables every screen reads,
                  so what shows here is what the desk will look like. */}
              <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3">
                <p className="text-xs font-medium text-gray-900 dark:text-white mb-2">
                  Preview
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-md px-3 py-1.5 text-xs font-medium text-white"
                    style={{ backgroundColor: brandColors.primaryColor }}
                  >
                    Primary action
                  </span>
                  <span
                    className="rounded-md px-3 py-1.5 text-xs font-medium text-white"
                    style={{ backgroundColor: brandColors.secondaryColor }}
                  >
                    Secondary
                  </span>
                  <span
                    className="rounded-md px-3 py-1.5 text-xs font-medium"
                    style={{
                      backgroundColor: brandColors.accentColor,
                      color: "#3d2f10",
                    }}
                  >
                    Accent
                  </span>
                  <span
                    className="rounded-md px-3 py-1.5 text-xs"
                    style={{
                      background: `linear-gradient(105deg, ${brandColors.primaryColor}, ${brandColors.secondaryColor})`,
                      color: "#ffffff",
                    }}
                  >
                    Patient record header
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Clinic Details
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Basic information about your clinic or hospital. This will be
                visible to patients and staff.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Clinic Name
                  </Label>
                  <Input {...register("clinicName")} />
                  {errors.clinicName ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.clinicName.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Tagline
                  </Label>
                  <Input {...register("tagline")} />
                  {errors.tagline ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.tagline.message}
                    </p>
                  ) : null}
                </div>
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Description
                </Label>
                <Textarea
                  {...register("description")}
                  className="resize-none h-20"
                />
                {errors.description ? (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                    {errors.description.message}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Contact Information
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                How patients and partners can reach your clinic.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Phone Number
                  </Label>
                  <Input
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    {...phoneNumberRegister}
                  />
                  {errors.phoneNumber ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.phoneNumber.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Email Address
                  </Label>
                  <Input type="email" {...register("emailAddress")} />
                  {errors.emailAddress ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.emailAddress.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Website
                  </Label>
                  <Input type="url" {...register("website")} />
                  {errors.website ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.website.message}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Regional Settings
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Configure timezone, language, currency, and date format for your
                clinic.
              </p>
            </div>
            <div className="space-y-4">
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Timezone
                  </Label>
                  <Controller
                    control={control}
                    name="timezone"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Asia/Kolkata">
                            India Standard Time (IST)
                          </SelectItem>
                          <SelectItem value="America/New_York">
                            Eastern Time (ET)
                          </SelectItem>
                          <SelectItem value="America/Chicago">
                            Central Time (CT)
                          </SelectItem>
                          <SelectItem value="America/Denver">
                            Mountain Time (MT)
                          </SelectItem>
                          <SelectItem value="America/Los_Angeles">
                            Pacific Time (PT)
                          </SelectItem>
                          <SelectItem value="Europe/London">
                            Greenwich Mean Time (GMT)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.timezone ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.timezone.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Language
                  </Label>
                  <Controller
                    control={control}
                    name="language"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="en">English (US)</SelectItem>
                          <SelectItem value="es">Spanish</SelectItem>
                          <SelectItem value="fr">French</SelectItem>
                          <SelectItem value="de">German</SelectItem>
                          <SelectItem value="hi">Hindi</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.language ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.language.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Currency
                  </Label>
                  <Controller
                    control={control}
                    name="currency"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="INR">INR (&#8377;)</SelectItem>
                          <SelectItem value="USD">USD ($)</SelectItem>
                          <SelectItem value="EUR">EUR (&#8364;)</SelectItem>
                          <SelectItem value="GBP">GBP (&#163;)</SelectItem>
                          <SelectItem value="CAD">CAD ($)</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.currency ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.currency.message}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                    Date Format
                  </Label>
                  <Controller
                    control={control}
                    name="dateFormat"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="MM/DD/YYYY">MM/DD/YYYY</SelectItem>
                          <SelectItem value="DD/MM/YYYY">DD/MM/YYYY</SelectItem>
                          <SelectItem value="YYYY-MM-DD">YYYY-MM-DD</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                  {errors.dateFormat ? (
                    <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                      {errors.dateFormat.message}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex items-start gap-3 p-3 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 mt-4">
                <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-blue-600 dark:text-blue-400" />
                <div>
                  <p className="text-xs text-blue-900 dark:text-blue-300 font-medium mb-0.5">
                    Regional Settings Note
                  </p>
                  <p className="text-xs text-blue-700 dark:text-blue-400/80 leading-relaxed">
                    Changes to timezone and date format will affect how dates
                    and times are displayed across your entire dashboard and
                    patient-facing portals.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Filters
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Choose whether the filter panel on list screens starts open or
                stays collapsed behind its toggle.
              </p>
            </div>
            <div className="space-y-4">
              <FilterPanelDefaultToggle />
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                Dashboard Layout
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                Switch between the default layout (tabs in header) and the
                docked layout (expandable sidebar + bottom tab bar).
              </p>
            </div>
            <div className="space-y-4">
              <DashboardLayoutToggle />
            </div>
          </div>

          <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                GST &amp; Taxes
              </h3>
              <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                The taxes services, procedures, invoices and purchase orders
                pick from. A bill splits a GST rate into equal CGST and SGST.
                Changing a rate applies from the next bill.
              </p>
            </div>
            <TaxRatesSettings canEdit={canUpdateSettings} />
          </div>

          {canManageMenus && (
            <>
              <div className="border-t border-gray-200 dark:border-zinc-800" />

              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Menu Visibility
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Choose which top bar modules and tabs the users of a role
                    see. Hiding a menu does not change the role&apos;s
                    permissions.
                  </p>
                </div>
                <MenuVisibilitySettings canEdit={canEditMenus} />
              </div>
            </>
          )}
        </div>
      </form>

      <MediaManager
        open={isMediaManagerOpen}
        onClose={() => setIsMediaManagerOpen(false)}
        onSelect={(file) => {
          if (currentImageField === "logo") {
            setSelectedLogo({ url: file.url, name: file.name });
            setValue("logoUrl", file.url, {
              shouldDirty: true,
              shouldValidate: true,
            });
          } else {
            setSelectedFavicon({ url: file.url, name: file.name });
            setValue("faviconUrl", file.url, {
              shouldDirty: true,
              shouldValidate: true,
            });
          }
          setIsMediaManagerOpen(false);
        }}
        selectedFileUrl={
          currentImageField === "logo"
            ? selectedLogo?.url
            : selectedFavicon?.url
        }
      />
    </>
  );
}

function FilterPanelDefaultToggle() {
  const [isOpenByDefault, setIsOpenByDefault] = useState(() =>
    readFilterPanelPreference(
      typeof window === "undefined" ? null : window.localStorage,
    ),
  );

  const choose = (next: boolean) => {
    if (next === isOpenByDefault) return;
    setIsOpenByDefault(next);
    writeFilterPanelPreference(next, window.localStorage);
    // Same-tab listeners (every mounted PageHeader) only see storage events we
    // dispatch ourselves, so the change applies without a reload.
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: FILTER_PANEL_PREFERENCE_KEY,
        newValue: String(next),
      }),
    );
  };

  const options: Array<{ value: boolean; title: string; description: string }> =
    [
      {
        value: true,
        title: "Open by default",
        description: "Filters are visible as soon as a list screen loads",
      },
      {
        value: false,
        title: "Keep collapsed",
        description: "Filters stay hidden until the filter icon is clicked",
      },
    ];

  return (
    <div className="space-y-3">
      {options.map((option) => {
        const isSelected = option.value === isOpenByDefault;
        return (
          <button
            key={String(option.value)}
            type="button"
            onClick={() => choose(option.value)}
            className={`w-full rounded-lg border p-4 text-left transition-colors ${
              isSelected
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 dark:bg-[var(--brand-primary)]/10"
                : "border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700"
            }`}
          >
            <div className="flex items-center gap-3">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                  isSelected
                    ? "bg-[var(--brand-primary)]/15"
                    : "bg-gray-100 dark:bg-zinc-900"
                }`}
              >
                <SlidersHorizontal
                  className={`w-4 h-4 ${
                    isSelected
                      ? "text-[var(--brand-primary)]"
                      : "text-gray-500 dark:text-zinc-400"
                  }`}
                />
              </div>
              <div className="flex-1">
                <div
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: isSelected ? 600 : 400 }}
                >
                  {option.title}
                </div>
                <div className="text-xs text-gray-500 dark:text-zinc-400">
                  {option.description}
                </div>
              </div>
              {isSelected ? (
                <Check className="w-4 h-4 text-[var(--brand-primary)]" />
              ) : null}
            </div>
          </button>
        );
      })}

      <div className="flex items-start gap-3 p-3 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50">
        <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-blue-600 dark:text-blue-400" />
        <p className="text-xs text-blue-700 dark:text-blue-400/80 leading-relaxed">
          This sets the starting state only — you can still show or hide filters
          on any screen with the{" "}
          <SlidersHorizontal className="w-3 h-3 inline-block mx-0.5" /> icon in
          the page header. The preference is stored on this device.
        </p>
      </div>
    </div>
  );
}

function DashboardLayoutToggle() {
  const [mode, setMode] = useState<"default" | "docked">(() => {
    try {
      return (
        (localStorage.getItem("kv-layout-mode") as "default" | "docked") ||
        "default"
      );
    } catch {
      return "default";
    }
  });

  const toggle = () => {
    const next = mode === "default" ? "docked" : "default";
    setMode(next);
    try {
      localStorage.setItem("kv-layout-mode", next);
    } catch {}
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "kv-layout-mode",
        newValue: next,
      }),
    );
    window.location.reload();
  };

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => mode !== "default" && toggle()}
        className={`w-full rounded-lg border p-4 text-left transition-colors ${
          mode === "default"
            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 dark:bg-[var(--brand-primary)]/10"
            : "border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700"
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center ${
              mode === "default"
                ? "bg-[var(--brand-primary)]/15"
                : "bg-gray-100 dark:bg-zinc-900"
            }`}
          >
            <LayoutDashboard
              className={`w-4 h-4 ${
                mode === "default"
                  ? "text-[var(--brand-primary)]"
                  : "text-gray-500 dark:text-zinc-400"
              }`}
            />
          </div>
          <div className="flex-1">
            <div
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: mode === "default" ? 600 : 400 }}
            >
              Default Layout
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              Tabs in top header bar, icon-only sidebar
            </div>
          </div>
          {mode === "default" ? (
            <Check className="w-4 h-4 text-[var(--brand-primary)]" />
          ) : null}
        </div>
      </button>

      <button
        type="button"
        onClick={() => mode !== "docked" && toggle()}
        className={`w-full rounded-lg border p-4 text-left transition-colors ${
          mode === "docked"
            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 dark:bg-[var(--brand-primary)]/10"
            : "border-gray-200 dark:border-zinc-800 hover:border-gray-300 dark:hover:border-zinc-700"
        }`}
      >
        <div className="flex items-center gap-3">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center ${
              mode === "docked"
                ? "bg-[var(--brand-primary)]/15"
                : "bg-gray-100 dark:bg-zinc-900"
            }`}
          >
            <Columns2
              className={`w-4 h-4 ${
                mode === "docked"
                  ? "text-[var(--brand-primary)]"
                  : "text-gray-500 dark:text-zinc-400"
              }`}
            />
          </div>
          <div className="flex-1">
            <div
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: mode === "docked" ? 600 : 400 }}
            >
              Docked Layout
            </div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">
              Expandable sidebar + bottom tab bar (top, left, bottom frame)
            </div>
          </div>
          {mode === "docked" ? (
            <Check className="w-4 h-4 text-[var(--brand-primary)]" />
          ) : null}
        </div>
      </button>

      <div className="flex items-start gap-3 p-3 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50">
        <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-blue-600 dark:text-blue-400" />
        <p className="text-xs text-blue-700 dark:text-blue-400/80 leading-relaxed">
          You can also toggle the layout anytime using the{" "}
          <Columns2 className="w-3 h-3 inline-block mx-0.5" /> icon in the top
          header bar.
        </p>
      </div>
    </div>
  );
}
