"use client";

import { useCallback, useEffect, useState } from "react";
import type { ElementType, ReactNode } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import {
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  RotateCcw,
  TestTube,
  Video,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  settingsService,
  type CallingSettings,
  TELECRM_DATA_SCOPES,
  type TelecrmDataScope,
  type TelecrmSettings,
} from "@/services/settings.service";
import {
  callingSettingsSchema,
  mapCallingSettingsServerError,
  MASKED_SECRET,
  normalizeSecretForApi,
  type CallingSettingsFormValues,
} from "./calling-settings.helpers";
import {
  mapTelecrmSettingsServerError,
  DEFAULT_TELECRM_DATA_SCOPES,
  MASKED_TELECRM_TOKEN,
  normalizeTelecrmTokenForApi,
  telecrmSettingsSchema,
  type TelecrmSettingsFormValues,
} from "./telecrm-settings.helpers";

function IntegrationSection({
  icon: Icon,
  iconColor,
  title,
  description,
  enabled,
  onToggle,
  connected,
  children,
}: {
  icon: ElementType;
  iconColor: string;
  title: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
  connected?: boolean;
  children: ReactNode | ((showSecrets: boolean) => ReactNode);
}) {
  const [showSecrets, setShowSecrets] = useState(false);

  return (
    <div>
      <div className="px-4 md:px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${iconColor}`}
          >
            <Icon className="w-4.5 h-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <span className="text-sm text-gray-900 dark:text-white">
                {title}
              </span>
              {connected !== undefined && (
                <Badge
                  variant="secondary"
                  className={`text-[0.625rem] px-1.5 py-0 ${
                    connected
                      ? "bg-green-500/10 text-green-600 dark:text-green-400"
                      : "bg-red-500/10 text-red-600 dark:text-red-400"
                  }`}
                >
                  <span className="flex items-center gap-1">
                    {connected ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : (
                      <XCircle className="w-3 h-3" />
                    )}
                    {connected ? "Configured" : "Not Configured"}
                  </span>
                </Badge>
              )}
            </div>
            <p className="text-xs text-gray-500 dark:text-zinc-500 mt-0.5">
              {description}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowSecrets(!showSecrets)}
            className="text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
            title={showSecrets ? "Hide secrets" : "Show secrets"}
          >
            {showSecrets ? (
              <EyeOff className="w-4 h-4" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
          </button>
          <Switch checked={enabled} onCheckedChange={onToggle} />
        </div>
      </div>

      {enabled && (
        <div className="px-4 md:px-6 py-4">
          {typeof children === "function" ? children(showSecrets) : children}
        </div>
      )}
    </div>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }
  return <p className="text-[0.6875rem] text-red-500 mt-1">{message}</p>;
}

const telecrmDataScopeCopy: Record<
  TelecrmDataScope,
  { label: string; description: string }
> = {
  appointments: {
    label: "Appointments",
    description: "Appointment booking lead data.",
  },
  patientBookings: {
    label: "Patient bookings",
    description: "Patient registration or booking lead data.",
  },
  procedureBookings: {
    label: "Procedure bookings",
    description: "Procedure package or booking lead data.",
  },
  websiteFormData: {
    label: "Website form data",
    description: "Public website contact enquiry data.",
  },
};

function applySettingsToForm(
  settings: CallingSettings,
): CallingSettingsFormValues {
  return {
    callingEnabled: settings.callingEnabled,
    defaultProvider: settings.defaultProvider,
    zoomEnabled: settings.zoomEnabled,
    zoomAccountId: settings.zoomAccountId || "",
    zoomClientId: settings.zoomClientId || "",
    zoomClientSecret: settings.zoomClientSecretConfigured ? MASKED_SECRET : "",
    googleMeetEnabled: settings.googleMeetEnabled,
    googleClientId: settings.googleClientId || "",
    googleClientSecret: settings.googleClientSecretConfigured
      ? MASKED_SECRET
      : "",
    googleRefreshToken: settings.googleRefreshTokenConfigured
      ? MASKED_SECRET
      : "",
    googleCalendarId: settings.googleCalendarId || "primary",
  };
}

function applyTelecrmSettingsToForm(
  settings: TelecrmSettings,
): TelecrmSettingsFormValues {
  return {
    enabled: settings.enabled,
    dataScopes: {
      ...DEFAULT_TELECRM_DATA_SCOPES,
      ...(settings.dataScopes ?? {}),
    },
    enterpriseId: settings.enterpriseId || "",
    asyncAccessToken: settings.asyncAccessTokenConfigured
      ? MASKED_TELECRM_TOKEN
      : "",
    leadIdentifierApiName: settings.leadIdentifierApiName || "phone",
    sourceFieldApiName: settings.sourceFieldApiName || "contact_source",
    sourceFieldValue: settings.sourceFieldValue || "Klinivate Website",
  };
}

export function TeleCRMSetupPage() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  // Saving needs the settings update permission; without it the page is
  // read-only, so the Reset / Save buttons are hidden.
  const { can } = useAuth();
  const canUpdateIntegrations = can("settings.integrations", "update");
  // The calling test-connection route accepts the integrations read permission.
  const canTestCalling = can("settings.integrations", ["read", "update"]);
  const [loading, setLoading] = useState(true);
  const [telecrmLoading, setTelecrmLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [telecrmSaving, setTelecrmSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [telecrmTesting, setTelecrmTesting] = useState(false);
  const [telecrmStatus, setTelecrmStatus] = useState<{
    lastTestStatus: string | null;
    lastSyncStatus: string | null;
    lastSyncError: string | null;
  }>({
    lastTestStatus: null,
    lastSyncStatus: null,
    lastSyncError: null,
  });

  const {
    control,
    formState: { errors },
    handleSubmit,
    register,
    reset,
    setError,
    watch,
  } = useForm<CallingSettingsFormValues>({
    resolver: zodResolver(callingSettingsSchema),
    defaultValues: {
      callingEnabled: false,
      defaultProvider: "zoom",
      zoomEnabled: false,
      zoomAccountId: "",
      zoomClientId: "",
      zoomClientSecret: "",
      googleMeetEnabled: false,
      googleClientId: "",
      googleClientSecret: "",
      googleRefreshToken: "",
      googleCalendarId: "primary",
    },
  });

  const {
    formState: { errors: telecrmErrors },
    handleSubmit: handleTelecrmSubmit,
    register: registerTelecrm,
    reset: resetTelecrm,
    setError: setTelecrmError,
    setValue: setTelecrmValue,
    watch: watchTelecrm,
  } = useForm<TelecrmSettingsFormValues>({
    resolver: zodResolver(telecrmSettingsSchema),
    defaultValues: {
      enabled: false,
      dataScopes: DEFAULT_TELECRM_DATA_SCOPES,
      enterpriseId: "",
      asyncAccessToken: "",
      leadIdentifierApiName: "phone",
      sourceFieldApiName: "contact_source",
      sourceFieldValue: "Klinivate Website",
    },
  });

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      const settings = await settingsService.getCallingSettings();
      reset(applySettingsToForm(settings));
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load calling settings",
      );
    } finally {
      setLoading(false);
    }
  }, [reset]);

  const loadTelecrmSettings = useCallback(async () => {
    try {
      setTelecrmLoading(true);
      const settings = await settingsService.getTelecrmSettings();
      resetTelecrm(applyTelecrmSettingsToForm(settings));
      setTelecrmStatus({
        lastTestStatus: settings.lastTestStatus,
        lastSyncStatus: settings.lastSyncStatus,
        lastSyncError: settings.lastSyncError,
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load TeleCRM settings",
      );
    } finally {
      setTelecrmLoading(false);
    }
  }, [resetTelecrm]);

  useEffect(() => {
    void loadSettings();
    void loadTelecrmSettings();
  }, [loadSettings, loadTelecrmSettings]);

  const handleResetAll = () => {
    void loadSettings();
    void loadTelecrmSettings();
  };

  const onSubmit = handleSubmit(async (values) => {
    try {
      setSaving(true);
      const updated = await settingsService.updateCallingSettings({
        callingEnabled: values.callingEnabled,
        defaultProvider: values.defaultProvider,
        zoomEnabled: values.zoomEnabled,
        zoomAccountId: values.zoomAccountId?.trim() || "",
        zoomClientId: values.zoomClientId?.trim() || "",
        zoomClientSecret: normalizeSecretForApi(values.zoomClientSecret),
        googleMeetEnabled: values.googleMeetEnabled,
        googleClientId: values.googleClientId?.trim() || "",
        googleClientSecret: normalizeSecretForApi(values.googleClientSecret),
        googleRefreshToken: normalizeSecretForApi(values.googleRefreshToken),
        googleCalendarId: values.googleCalendarId?.trim() || "primary",
      });
      reset(applySettingsToForm(updated));
      toast.success("Calling settings saved successfully");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save settings";
      const mapped = mapCallingSettingsServerError(message);
      if (mapped.field === "root") {
        setError("root", { message });
      } else {
        setError(mapped.field, { message: mapped.message });
      }
      toast.error(message);
    } finally {
      setSaving(false);
    }
  });

  const onTelecrmSubmit = handleTelecrmSubmit(async (values) => {
    try {
      setTelecrmSaving(true);
      const updated = await settingsService.updateTelecrmSettings({
        enabled: values.enabled,
        dataScopes: values.dataScopes,
        enterpriseId: values.enterpriseId?.trim() || "",
        asyncAccessToken: normalizeTelecrmTokenForApi(values.asyncAccessToken),
        leadIdentifierApiName: values.leadIdentifierApiName?.trim() || "phone",
        sourceFieldApiName: values.sourceFieldApiName?.trim() || "",
        sourceFieldValue:
          values.sourceFieldValue?.trim() || "Klinivate Website",
      });
      resetTelecrm(applyTelecrmSettingsToForm(updated));
      setTelecrmStatus({
        lastTestStatus: updated.lastTestStatus,
        lastSyncStatus: updated.lastSyncStatus,
        lastSyncError: updated.lastSyncError,
      });
      toast.success("TeleCRM settings saved successfully");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to save TeleCRM settings";
      const mapped = mapTelecrmSettingsServerError(message);
      if (mapped.field === "root") {
        setTelecrmError("root", { message });
      } else {
        setTelecrmError(mapped.field, { message: mapped.message });
      }
      toast.error(message);
    } finally {
      setTelecrmSaving(false);
    }
  });

  const handleSaveAll = () => {
    void onSubmit();
    void onTelecrmSubmit();
  };

  const handleTestConnection = async () => {
    try {
      setTesting(true);
      const result = await settingsService.testCallingConnection();
      toast.success(
        `${result.provider === "zoom" ? "Zoom" : "Google Meet"} connection verified`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Connection test failed",
      );
    } finally {
      setTesting(false);
    }
  };

  const handleTelecrmTestConnection = async () => {
    try {
      setTelecrmTesting(true);
      const result = await settingsService.testTelecrmConnection();
      setTelecrmStatus((current) => ({
        ...current,
        lastTestStatus: result.status,
        lastSyncError: null,
      }));
      toast.success("TeleCRM async request queued");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "TeleCRM connection test failed",
      );
    } finally {
      setTelecrmTesting(false);
    }
  };

  const callingEnabled = watch("callingEnabled");
  const zoomEnabled = watch("zoomEnabled");
  const googleMeetEnabled = watch("googleMeetEnabled");
  const telecrmEnabled = watchTelecrm("enabled");
  const telecrmDataScopes = watchTelecrm("dataScopes");

  return (
    <>
      <PageHeader
        title={activeTab?.label || "Integrations"}
        breadcrumbs={[
          { label: "Settings" },
          { label: activeTab?.label || "Integrations" },
        ]}
        actions={[
          ...(canUpdateIntegrations
            ? [
              {
                label: "Reset",
                icon: RotateCcw,
                onClick: handleResetAll,
                variant: "outline" as const,
                disabled: loading || telecrmLoading || saving || telecrmSaving,
              },
              {
                label: saving || telecrmSaving ? "Saving..." : "Save Changes",
                icon: saving || telecrmSaving ? Loader2 : Check,
                onClick: handleSaveAll,
                variant: "primary" as const,
                disabled: loading || telecrmLoading || saving || telecrmSaving,
              },
            ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="divide-y divide-gray-200 dark:divide-zinc-800">
            <IntegrationSection
              icon={Video}
              iconColor="bg-blue-500/10 text-blue-600 dark:text-blue-400"
              title="Calling Provider"
              description="Use the clinic integration account to create links after video appointment payment"
              enabled={callingEnabled}
              onToggle={() =>
                reset({ ...watch(), callingEnabled: !callingEnabled })
              }
            >
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                    Default Provider
                  </Label>
                  <Controller
                    control={control}
                    name="defaultProvider"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={field.onChange}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="zoom">Zoom</SelectItem>
                          <SelectItem value="google_meet">
                            Google Meet
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div className="flex items-end">
                  {canTestCalling && (
                  <button
                    type="button"
                    onClick={handleTestConnection}
                    disabled={testing || loading}
                    className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline disabled:opacity-60"
                  >
                    {testing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <TestTube className="w-3.5 h-3.5" />
                    )}
                    Test Connection
                  </button>
                  )}
                </div>
              </div>
              <FieldError message={errors.root?.message} />
            </IntegrationSection>

            <IntegrationSection
              icon={Globe}
              iconColor="bg-violet-500/10 text-violet-600 dark:text-violet-400"
              title="TeleCRM Website Leads"
              description="Queue public website contact enquiries into TeleCRM using the Async API"
              enabled={telecrmEnabled}
              onToggle={() =>
                resetTelecrm({ ...watchTelecrm(), enabled: !telecrmEnabled })
              }
              connected={Boolean(
                watchTelecrm("enterpriseId") &&
                watchTelecrm("asyncAccessToken"),
              )}
            >
              {(showSecrets) => (
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Enterprise ID
                      </Label>
                      <Input {...registerTelecrm("enterpriseId")} />
                      <FieldError
                        message={telecrmErrors.enterpriseId?.message}
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Async Bearer Token
                      </Label>
                      <Input
                        type={showSecrets ? "text" : "password"}
                        {...registerTelecrm("asyncAccessToken")}
                      />
                      <FieldError
                        message={telecrmErrors.asyncAccessToken?.message}
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Lead Identifier API Name
                      </Label>
                      <Input {...registerTelecrm("leadIdentifierApiName")} />
                      <FieldError
                        message={telecrmErrors.leadIdentifierApiName?.message}
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Source Field API Name
                      </Label>
                      <Input {...registerTelecrm("sourceFieldApiName")} />
                      <FieldError
                        message={telecrmErrors.sourceFieldApiName?.message}
                      />
                    </div>
                    <div>
                      <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                        Source Value
                      </Label>
                      <Input {...registerTelecrm("sourceFieldValue")} />
                      <FieldError
                        message={telecrmErrors.sourceFieldValue?.message}
                      />
                    </div>
                    <div className="flex items-end">
                      {canUpdateIntegrations && (
                      <button
                        type="button"
                        onClick={handleTelecrmTestConnection}
                        disabled={telecrmTesting || telecrmLoading}
                        className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline disabled:opacity-60"
                      >
                        {telecrmTesting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <KeyRound className="w-3.5 h-3.5" />
                        )}
                        Test Async Token
                      </button>
                      )}
                    </div>
                  </div>
                  <div className="rounded-md border border-gray-200 dark:border-zinc-800 overflow-hidden">
                    <div className="px-3 py-2 border-b border-gray-100 dark:border-zinc-800/50">
                      <span className="text-xs font-medium text-gray-900 dark:text-white">
                        Data to send
                      </span>
                    </div>
                    <div className="grid sm:grid-cols-2">
                      {TELECRM_DATA_SCOPES.map((scope) => (
                        <label
                          key={scope}
                          className="p-3 border-b sm:border-r border-gray-100 dark:border-zinc-800/50 flex items-start gap-3 cursor-pointer"
                        >
                          <Checkbox
                            checked={Boolean(telecrmDataScopes?.[scope])}
                            onCheckedChange={(checked) =>
                              setTelecrmValue(
                                `dataScopes.${scope}`,
                                checked === true,
                                {
                                  shouldDirty: true,
                                  shouldValidate: true,
                                },
                              )
                            }
                          />
                          <span>
                            <span className="block text-xs font-medium text-gray-900 dark:text-white">
                              {telecrmDataScopeCopy[scope].label}
                            </span>
                            <span className="block text-[0.6875rem] text-gray-500 dark:text-zinc-500 mt-0.5 leading-4">
                              {telecrmDataScopeCopy[scope].description}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                    <FieldError message={telecrmErrors.dataScopes?.message} />
                  </div>
                  <div className="rounded-md border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/50 p-3">
                    <div className="grid sm:grid-cols-3 gap-3 text-xs">
                      <div>
                        <span className="text-gray-500 dark:text-zinc-500">
                          Last test
                        </span>
                        <p className="text-gray-900 dark:text-white mt-0.5">
                          {telecrmStatus.lastTestStatus || "Not tested"}
                        </p>
                      </div>
                      <div>
                        <span className="text-gray-500 dark:text-zinc-500">
                          Last sync
                        </span>
                        <p className="text-gray-900 dark:text-white mt-0.5">
                          {telecrmStatus.lastSyncStatus || "No sync yet"}
                        </p>
                      </div>
                      <div>
                        <span className="text-gray-500 dark:text-zinc-500">
                          Last error
                        </span>
                        <p className="text-gray-900 dark:text-white mt-0.5 break-words">
                          {telecrmStatus.lastSyncError || "None"}
                        </p>
                      </div>
                    </div>
                  </div>
                  <FieldError message={telecrmErrors.root?.message} />
                </div>
              )}
            </IntegrationSection>

            <IntegrationSection
              icon={Video}
              iconColor="bg-green-500/10 text-green-600 dark:text-green-400"
              title="Zoom"
              description="Configure Zoom Server-to-Server OAuth credentials"
              enabled={zoomEnabled}
              onToggle={() => reset({ ...watch(), zoomEnabled: !zoomEnabled })}
              connected={Boolean(
                watch("zoomClientId") && watch("zoomAccountId"),
              )}
            >
              {(showSecrets) => (
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Account ID
                    </Label>
                    <Input {...register("zoomAccountId")} />
                    <FieldError message={errors.zoomAccountId?.message} />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Client ID
                    </Label>
                    <Input {...register("zoomClientId")} />
                    <FieldError message={errors.zoomClientId?.message} />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Client Secret
                    </Label>
                    <Input
                      type={showSecrets ? "text" : "password"}
                      {...register("zoomClientSecret")}
                    />
                    <FieldError message={errors.zoomClientSecret?.message} />
                  </div>
                </div>
              )}
            </IntegrationSection>

            <IntegrationSection
              icon={Video}
              iconColor="bg-purple-500/10 text-purple-600 dark:text-purple-400"
              title="Google Meet"
              description="Configure Google OAuth credentials and Calendar Meet creation"
              enabled={googleMeetEnabled}
              onToggle={() =>
                reset({ ...watch(), googleMeetEnabled: !googleMeetEnabled })
              }
              connected={Boolean(
                watch("googleClientId") && watch("googleCalendarId"),
              )}
            >
              {(showSecrets) => (
                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Client ID
                    </Label>
                    <Input {...register("googleClientId")} />
                    <FieldError message={errors.googleClientId?.message} />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Calendar ID
                    </Label>
                    <Input {...register("googleCalendarId")} />
                    <FieldError message={errors.googleCalendarId?.message} />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Client Secret
                    </Label>
                    <Input
                      type={showSecrets ? "text" : "password"}
                      {...register("googleClientSecret")}
                    />
                    <FieldError message={errors.googleClientSecret?.message} />
                  </div>
                  <div>
                    <Label className="text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block">
                      Refresh Token
                    </Label>
                    <Input
                      type={showSecrets ? "text" : "password"}
                      {...register("googleRefreshToken")}
                    />
                    <FieldError message={errors.googleRefreshToken?.message} />
                  </div>
                </div>
              )}
            </IntegrationSection>
          </div>
        </div>
      </div>
    </>
  );
}
