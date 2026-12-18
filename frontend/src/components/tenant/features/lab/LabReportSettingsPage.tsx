"use client";

import { useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { ImagePlus, Microscope, Pencil, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import {
  LAB_SHIMMER_MIN_VISIBLE_MS,
  LabPageSkeleton,
} from "@/components/tenant/features/lab/LabPageSkeleton";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { labService, type LabReportSettings } from "@/services/lab.service";
import { useAuth } from "@/contexts/AuthContext";
import {
  emptyLabReportSettingsValues,
  LAB_LOGO_MAX_BYTES,
  LAB_LOGO_TYPES,
  LAB_REPORT_COLOR_PRESETS,
  labReportSettingsSchema,
  type LabReportSettingsFormValues,
} from "@/components/tenant/features/lab/lab-report-settings.validation";

function toFormValues(
  settings: LabReportSettings,
): LabReportSettingsFormValues {
  return {
    reportColor: settings.reportColor,
    labName: settings.labName ?? "",
    logoUrl: settings.logoUrl ?? "",
    showWatermark: settings.showWatermark,
    labEmail: settings.labEmail ?? "",
    labPhone: settings.labPhone ?? "",
  };
}

export function LabReportSettingsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  // lab.controller.ts: PUT report-settings is tenant:diagnostics.laboratory:orders.
  const canEditSettings = can("diagnostics.laboratory", "orders");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Opens read-only; Edit unlocks the form, Cancel restores what was saved.
  const [isEditing, setIsEditing] = useState(false);
  const savedValues = useRef<LabReportSettingsFormValues>(
    emptyLabReportSettingsValues,
  );
  const {
    register,
    handleSubmit,
    control,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors },
  } = useForm<LabReportSettingsFormValues>({
    resolver: zodResolver(labReportSettingsSchema),
    defaultValues: emptyLabReportSettingsValues,
  });
  const color = watch("reportColor");
  const logo = watch("logoUrl");

  const handleLogoFile = (file: File | undefined) => {
    if (!file) return;
    if (!(LAB_LOGO_TYPES as readonly string[]).includes(file.type)) {
      toast.error("Logo must be a PNG or JPG image");
      return;
    }
    if (file.size > LAB_LOGO_MAX_BYTES) {
      toast.error("Logo must be 700 KB or smaller");
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      setValue("logoUrl", String(reader.result), { shouldDirty: true });
    reader.onerror = () => toast.error("Could not read that image");
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    const load = async () => {
      const startedAt = Date.now();
      try {
        const settings = await labService.getReportSettings();
        const values = toFormValues(settings);
        savedValues.current = values;
        reset(values);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load report settings",
        );
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };
    void load();
  }, [reset]);

  const onSubmit = async (values: LabReportSettingsFormValues) => {
    setSaving(true);
    try {
      const saved = await labService.updateReportSettings({
        reportColor: values.reportColor,
        labName: values.labName || null,
        logoUrl: values.logoUrl,
        showWatermark: values.showWatermark,
        labEmail: values.labEmail || null,
        labPhone: values.labPhone || null,
      });
      const savedFormValues = toFormValues(saved);
      savedValues.current = savedFormValues;
      reset(savedFormValues);
      setIsEditing(false);
      toast.success("Report settings saved");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save settings";
      const lowered = message.toLowerCase();
      if (lowered.includes("logo")) {
        setError("logoUrl", { type: "server", message });
      } else if (lowered.includes("email")) {
        setError("labEmail", { type: "server", message });
      } else if (lowered.includes("number") || lowered.includes("phone")) {
        setError("labPhone", { type: "server", message });
      } else if (lowered.includes("colour") || lowered.includes("color")) {
        setError("reportColor", { type: "server", message });
      } else {
        toast.error(message);
        return;
      }
      toast.error("Please fix the highlighted field and try again");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Report Settings"
        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Report Settings" },
        ]}
        actions={
          isEditing
            ? [
                {
                  label: "Cancel",
                  icon: X,
                  onClick: () => {
                    reset(savedValues.current);
                    setIsEditing(false);
                  },
                  variant: "outline",
                },
                {
                  label: saving ? "Saving..." : "Save",
                  icon: Save,
                  onClick: handleSubmit(onSubmit),
                  variant: "primary",
                },
              ]
            : [
                // The Test Catalog opens from here (user request, 26-10-2026).
                {
                  label: "Test Catalog",
                  icon: Microscope,
                  onClick: () => navigateTo("/lab/tests"),
                  variant: "outline" as const,
                },
                ...(canEditSettings
                  ? [
                      {
                        label: "Edit",
                        icon: Pencil,
                        onClick: () => setIsEditing(true),
                        variant: "primary" as const,
                      },
                    ]
                  : []),
              ]
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {loading ? (
        <LabPageSkeleton variant="form" />
      ) : (
        <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
            <fieldset disabled={!isEditing} className="contents">
            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Lab identity
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  The name and logo printed at the top of every lab report. Leave blank to use the clinic&apos;s own.
                </p>
              </div>
              <div className="grid md:grid-cols-2 gap-4 items-start">
                <FormField label="Lab name" error={errors.labName?.message}>
                  <Input placeholder="City Diagnostics Lab" maxLength={150} {...register("labName")} />
                </FormField>
                <FormField label="Lab logo" error={errors.logoUrl?.message}>
                  <div className="flex items-center gap-3">
                    {logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={logo}
                        alt="Lab logo"
                        className="h-12 max-w-[140px] rounded border border-gray-200 dark:border-zinc-800 bg-white object-contain p-1"
                      />
                    ) : null}
                    <label className="inline-flex">
                      <input
                        type="file"
                        accept="image/png,image/jpeg"
                        className="sr-only"
                        onChange={(event) => {
                          handleLogoFile(event.target.files?.[0]);
                          event.target.value = "";
                        }}
                      />
                      <span className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-gray-200 dark:border-zinc-700 px-3 text-sm text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-zinc-900">
                        <ImagePlus className="h-3.5 w-3.5" />
                        {logo ? "Change logo" : "Upload logo"}
                      </span>
                    </label>
                    {logo ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setValue("logoUrl", "", { shouldDirty: true })}
                        aria-label="Remove logo"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[0.625rem] text-gray-400 dark:text-zinc-500">PNG or JPG, up to 700 KB.</p>
                </FormField>
                <div className="md:col-span-2 flex items-center justify-between gap-4 rounded-md border border-gray-200 dark:border-zinc-800 px-3 py-2.5">
                  <div>
                    <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>Logo watermark</p>
                    <p className="text-xs text-gray-600 dark:text-zinc-400">
                      Show the logo faintly in the centre of every report page.
                    </p>
                  </div>
                  <Controller
                    control={control}
                    name="showWatermark"
                    render={({ field }) => (
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        disabled={!logo}
                        aria-label="Show logo as watermark"
                      />
                    )}
                  />
                </div>
              </div>
            </div>

            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Report colour
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Colour of the header and footer bands on the printed lab report.
                </p>
              </div>
              <div className="space-y-4">
                <Controller
                  control={control}
                  name="reportColor"
                  render={({ field }) => (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {LAB_REPORT_COLOR_PRESETS.map((preset) => (
                          <button
                            key={preset.value}
                            type="button"
                            title={preset.label}
                            aria-label={preset.label}
                            onClick={() => field.onChange(preset.value)}
                            className="h-8 w-8 rounded-full border-2 transition-shadow"
                            style={{
                              backgroundColor: preset.value,
                              borderColor:
                                field.value.toLowerCase() === preset.value
                                  ? "var(--brand-primary)"
                                  : "transparent",
                              boxShadow:
                                field.value.toLowerCase() === preset.value
                                  ? "0 0 0 2px rgba(0,0,0,0.08)"
                                  : "none",
                            }}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Pick a custom colour"
                          value={/^#[0-9a-fA-F]{6}$/.test(field.value) ? field.value : "#fdc82f"}
                          onChange={(event) => field.onChange(event.target.value)}
                          className="h-8 w-10 cursor-pointer rounded border border-gray-200 dark:border-zinc-700 bg-transparent p-0.5"
                        />
                      </div>
                      <div className="max-w-[200px]">
                        <FormField label="Hex colour" error={errors.reportColor?.message}>
                          <Input
                            value={field.value}
                            onChange={(event) => field.onChange(event.target.value)}
                            placeholder="#fdc82f"
                            maxLength={7}
                          />
                        </FormField>
                      </div>
                    </div>
                  )}
                />
                <div
                  className="h-9 rounded-md border border-gray-200 dark:border-zinc-800"
                  style={{
                    backgroundColor: /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#fdc82f",
                  }}
                  aria-hidden="true"
                />
              </div>
            </div>

            <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
              <div>
                <h3 className="text-sm text-gray-900 dark:text-white mb-1" style={{ fontWeight: 600 }}>
                  Lab contact
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Printed in the report header and footer. Leave blank to use the clinic&apos;s own contact details.
                </p>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <FormField label="Lab email" error={errors.labEmail?.message}>
                  <Input type="email" placeholder="lab@yourclinic.com" {...register("labEmail")} />
                </FormField>
                <FormField label="Lab contact number" error={errors.labPhone?.message}>
                  <Input type="tel" placeholder="+91 80 4567 8901" {...register("labPhone")} />
                </FormField>
              </div>
            </div>
            </fieldset>
          </div>
        </div>
      )}
    </>
  );
}

function FormField({
  label,
  children,
  error,
}: {
  label: string;
  children: React.ReactNode;
  error?: string;
}) {
  return (
    <div>
      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
        {label}
      </Label>
      {children}
      {error ? <p className="mt-1 text-xs text-red-500">{error}</p> : null}
    </div>
  );
}
