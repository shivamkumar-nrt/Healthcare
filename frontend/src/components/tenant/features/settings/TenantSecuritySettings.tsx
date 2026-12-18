"use client";

import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { RotateCcw, Check, AlertTriangle, Loader2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { settingsService, type SecuritySettings } from "@/services/settings.service";
import {
  emptySecuritySettingsValues,
  getSecurityErrorField,
  securitySettingsSchema,
  type SecuritySettingsFormInputValues,
  toSecurityFormValues,
  toSecurityUpdatePayload,
  type SecuritySettingsFormValues,
} from "./tenant-security-settings.helpers";

export function TenantSecuritySettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } =
    useTenantDashboardContext();
  // Saving needs the settings update permission; without it the page is
  // read-only, so the Reset / Save buttons are hidden.
  const { can } = useAuth();
  const canUpdateSettings = can("settings.security", "update");
  const [loading, setLoading] = useState(true);
  const [savedSettings, setSavedSettings] = useState<SecuritySettings | null>(null);

  const {
    register,
    control,
    watch,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<
    SecuritySettingsFormInputValues,
    unknown,
    SecuritySettingsFormValues
  >({
    resolver: zodResolver(securitySettingsSchema),
    defaultValues: emptySecuritySettingsValues,
  });

  const requireSpecialChars = watch("requireSpecialChars");
  const require2FA = watch("require2FA");
  const allow2FAApp = watch("allow2FAApp");
  const allow2FASMS = watch("allow2FASMS");
  const allow2FAEmail = watch("allow2FAEmail");
  const preventPasswordReuse = watch("preventPasswordReuse");

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const data = await settingsService.getSecuritySettings();
        setSavedSettings(data);
        reset(toSecurityFormValues(data));
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load security settings",
        );
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [reset]);

  const handleReset = () => {
    if (!savedSettings) {
      reset(emptySecuritySettingsValues);
      return;
    }

    reset(toSecurityFormValues(savedSettings));
    toast.info("Settings reverted to last saved state");
  };

  const onSubmit = async (values: SecuritySettingsFormValues) => {
    try {
      const updated = await settingsService.updateSecuritySettings(
        toSecurityUpdatePayload(values),
      );
      setSavedSettings(updated);
      reset(toSecurityFormValues(updated));
      toast.success("Security settings saved successfully");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to save security settings";
      const field = getSecurityErrorField(message);

      if (field) {
        setError(field, { type: "server", message }, { shouldFocus: true });
        return;
      }

      toast.error(message);
    }
  };

  return (
    <>
      <PageHeader
        title={activeTab?.label || "Security"}
        breadcrumbs={[
          { label: "Settings", onClick: () => undefined },
          { label: activeTab?.label || "Security" },
        ]}
        actions={[
          ...(canUpdateSettings
            ? [
              {
                label: "Reset",
                icon: RotateCcw,
                onClick: handleReset,
                variant: "outline" as const,
                disabled: loading || isSubmitting,
              },
              {
                label: isSubmitting ? "Saving..." : "Save Changes",
                icon: isSubmitting ? Loader2 : Check,
                onClick: handleSubmit(onSubmit),
                variant: "primary" as const,
                disabled: loading || isSubmitting,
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
          {loading ? (
            <div className="p-6 flex items-center gap-3 text-sm text-gray-600 dark:text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading security settings...
            </div>
          ) : (
            <>
              <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                    Password Policy
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Define password requirements for all users. Strong password
                    policies help protect accounts from unauthorized access.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Minimum Password Length
                      </Label>
                      <Input
                        type="number"
                        min="6"
                        max="32"
                        {...register("minPasswordLength", {
                          valueAsNumber: true,
                        })}
                      />
                      {errors.minPasswordLength ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.minPasswordLength.message}
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Password Expiration
                      </Label>
                      <Controller
                        control={control}
                        name="passwordExpiration"
                        render={({ field }) => (
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="never">Never</SelectItem>
                              <SelectItem value="30">30 days</SelectItem>
                              <SelectItem value="60">60 days</SelectItem>
                              <SelectItem value="90">90 days</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      />
                      {errors.passwordExpiration ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.passwordExpiration.message}
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <Label className="text-xs font-medium mb-2 block">
                        Require Uppercase Letters
                      </Label>
                      <Controller
                        control={control}
                        name="requireUppercase"
                        render={({ field }) => (
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        )}
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-medium mb-2 block">
                        Require Lowercase Letters
                      </Label>
                      <Controller
                        control={control}
                        name="requireLowercase"
                        render={({ field }) => (
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        )}
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-medium mb-2 block">
                        Require Numbers
                      </Label>
                      <Controller
                        control={control}
                        name="requireNumbers"
                        render={({ field }) => (
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        )}
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-medium mb-2 block">
                        Require Special Characters
                      </Label>
                      <Controller
                        control={control}
                        name="requireSpecialChars"
                        render={({ field }) => (
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        )}
                      />
                    </div>
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Prevent Password Reuse
                      </Label>
                      <Input
                        type="number"
                        min="0"
                        max="24"
                        {...register("preventPasswordReuse", {
                          valueAsNumber: true,
                        })}
                      />
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mt-2">
                        Prevent reusing last {Number(preventPasswordReuse) || 0}{" "}
                        passwords
                      </p>
                      {errors.preventPasswordReuse ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.preventPasswordReuse.message}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Allowed Special Characters
                      </Label>
                      <Input
                        type="text"
                        placeholder="!@#$%^&*()_+-=[]{}|;:,.<>?"
                        disabled={!requireSpecialChars}
                        {...register("allowedSpecialChars")}
                      />
                      <p className="text-xs text-gray-500 dark:text-zinc-500 mt-2">
                        {requireSpecialChars
                          ? "Define which special characters are allowed"
                          : "Enable special characters requirement first"}
                      </p>
                      {errors.allowedSpecialChars ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.allowedSpecialChars.message}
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
                    Two-Factor Authentication
                  </h3>
                  <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                    Add an extra layer of security by requiring users to verify
                    their identity with a second authentication method.
                  </p>
                </div>
                <div className="space-y-4">
                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-medium mb-2 block">
                        Require 2FA for All Users
                      </Label>
                      <Controller
                        control={control}
                        name="require2FA"
                        render={({ field }) => (
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        )}
                      />
                      {errors.require2FA ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.require2FA.message}
                        </p>
                      ) : null}
                    </div>

                    <div>
                      <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                        Remember Trusted Devices
                      </Label>
                      <Controller
                        control={control}
                        name="rememberDeviceDuration"
                        render={({ field }) => (
                          <Select
                            value={field.value}
                            onValueChange={field.onChange}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="7">7 days</SelectItem>
                              <SelectItem value="14">14 days</SelectItem>
                              <SelectItem value="30">30 days</SelectItem>
                              <SelectItem value="60">60 days</SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      />
                      {errors.rememberDeviceDuration ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.rememberDeviceDuration.message}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  {require2FA && !allow2FAApp && !allow2FASMS && !allow2FAEmail ? (
                    <Alert>
                      <AlertTriangle />
                      <AlertDescription>
                        Enable at least one authentication method below.
                      </AlertDescription>
                    </Alert>
                  ) : null}

                  <div className="grid md:grid-cols-2 gap-4">
                    <div>
                      <Label className="text-xs font-medium mb-2 block">
                        Authenticator App
                      </Label>
                      <Controller
                        control={control}
                        name="allow2FAApp"
                        render={({ field }) => (
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        )}
                      />
                      {errors.allow2FAApp ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.allow2FAApp.message}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <Label className="text-xs font-medium mb-2 block">
                        SMS Verification
                      </Label>
                      <Controller
                        control={control}
                        name="allow2FASMS"
                        render={({ field }) => (
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        )}
                      />
                      {errors.allow2FASMS ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.allow2FASMS.message}
                        </p>
                      ) : null}
                    </div>
                    <div>
                      <Label className="text-xs font-medium mb-2 block">
                        Email Verification
                      </Label>
                      <Controller
                        control={control}
                        name="allow2FAEmail"
                        render={({ field }) => (
                          <Switch
                            checked={field.value}
                            onCheckedChange={field.onChange}
                          />
                        )}
                      />
                      {errors.allow2FAEmail ? (
                        <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                          {errors.allow2FAEmail.message}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </form>
    </>
  );
}
