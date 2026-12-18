"use client";

import { useCallback, useEffect, useState } from "react";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { RotateCcw, Check, AlertTriangle, Loader2 } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  settingsService,
  SecuritySettings as ISecuritySettings,
  UpdateSecuritySettingsDto,
} from "@/services/settings.service";
import { toast } from "sonner";

interface SecurityFormData {
  minPasswordLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSpecialChars: boolean;
  allowedSpecialChars: string;
  passwordExpiration: string;
  preventPasswordReuse: number;
  require2FA: boolean;
  allow2FAApp: boolean;
  allow2FASMS: boolean;
  allow2FAEmail: boolean;
  rememberDeviceDuration: string;
}

function toFormData(settings: ISecuritySettings): SecurityFormData {
  return {
    minPasswordLength: settings.minPasswordLength,
    requireUppercase: settings.requireUppercase,
    requireLowercase: settings.requireLowercase,
    requireNumbers: settings.requireNumbers,
    requireSpecialChars: settings.requireSpecialChars,
    allowedSpecialChars: settings.allowedSpecialChars,
    passwordExpiration:
      settings.passwordExpirationDays === null
        ? "never"
        : String(settings.passwordExpirationDays),
    preventPasswordReuse: settings.preventPasswordReuseCount,
    require2FA: settings.require2FA,
    allow2FAApp: settings.allow2FAApp,
    allow2FASMS: settings.allow2FASMS,
    allow2FAEmail: settings.allow2FAEmail,
    rememberDeviceDuration: String(settings.rememberDeviceDays),
  };
}

function toUpdateDto(formData: SecurityFormData): UpdateSecuritySettingsDto {
  return {
    minPasswordLength: formData.minPasswordLength,
    requireUppercase: formData.requireUppercase,
    requireLowercase: formData.requireLowercase,
    requireNumbers: formData.requireNumbers,
    requireSpecialChars: formData.requireSpecialChars,
    allowedSpecialChars: formData.allowedSpecialChars,
    passwordExpirationDays:
      formData.passwordExpiration === "never"
        ? null
        : Number(formData.passwordExpiration),
    preventPasswordReuseCount: formData.preventPasswordReuse,
    require2FA: formData.require2FA,
    allow2FAApp: formData.allow2FAApp,
    allow2FASMS: formData.allow2FASMS,
    allow2FAEmail: formData.allow2FAEmail,
    rememberDeviceDays: Number(formData.rememberDeviceDuration),
  };
}

export function SecuritySettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canSettingUpdate = can("setting", "update");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState<ISecuritySettings | null>(null);
  const [formData, setFormData] = useState<SecurityFormData | null>(null);

  const fetchSettings = useCallback(async () => {
    try {
      setLoading(true);
      const data = await settingsService.getSecuritySettings();
      setSettings(data);
      setFormData(toFormData(data));
    } catch (error) {
      toast.error("Failed to load security settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleSave = async () => {
    if (!formData) return;

    if (
      formData.require2FA &&
      !formData.allow2FAApp &&
      !formData.allow2FASMS &&
      !formData.allow2FAEmail
    ) {
      toast.error("Enable at least one 2FA method when 2FA is required");
      return;
    }

    if (formData.requireSpecialChars && !formData.allowedSpecialChars.trim()) {
      toast.error("Allowed special characters cannot be empty");
      return;
    }

    try {
      setSaving(true);
      const updated = await settingsService.updateSecuritySettings(
        toUpdateDto(formData),
      );
      setSettings(updated);
      setFormData(toFormData(updated));
      toast.success("Security settings saved successfully");
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to save security settings";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (!settings) return;
    setFormData(toFormData(settings));
    toast.info("Settings reverted to last saved state");
  };

  if (!formData) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
      </div>
    );
  }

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
                  onClick: handleReset,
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
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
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
                      value={formData.minPasswordLength}
                      min="6"
                      max="32"
                      disabled={!canSettingUpdate}
                      onChange={(e) =>
                        setFormData((prev) =>
                          prev
                            ? {
                                ...prev,
                                minPasswordLength: Number(e.target.value),
                              }
                            : prev,
                        )
                      }
                    />
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Password Expiration
                    </Label>
                    <Select
                      disabled={!canSettingUpdate}
                      value={formData.passwordExpiration}
                      onValueChange={(value) =>
                        setFormData((prev) =>
                          prev ? { ...prev, passwordExpiration: value } : prev,
                        )
                      }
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
                  </div>

                  <div>
                    <Label className="text-xs font-medium mb-2 block">
                      Require Uppercase Letters
                    </Label>
                    <Switch
                      checked={formData.requireUppercase}
                      disabled={!canSettingUpdate}
                      onCheckedChange={(checked) =>
                        setFormData((prev) =>
                          prev ? { ...prev, requireUppercase: checked } : prev,
                        )
                      }
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium mb-2 block">
                      Require Lowercase Letters
                    </Label>
                    <Switch
                      checked={formData.requireLowercase}
                      disabled={!canSettingUpdate}
                      onCheckedChange={(checked) =>
                        setFormData((prev) =>
                          prev ? { ...prev, requireLowercase: checked } : prev,
                        )
                      }
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium mb-2 block">
                      Require Numbers
                    </Label>
                    <Switch
                      checked={formData.requireNumbers}
                      disabled={!canSettingUpdate}
                      onCheckedChange={(checked) =>
                        setFormData((prev) =>
                          prev ? { ...prev, requireNumbers: checked } : prev,
                        )
                      }
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium mb-2 block">
                      Require Special Characters
                    </Label>
                    <Switch
                      checked={formData.requireSpecialChars}
                      disabled={!canSettingUpdate}
                      onCheckedChange={(checked) =>
                        setFormData((prev) =>
                          prev ? { ...prev, requireSpecialChars: checked } : prev,
                        )
                      }
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Prevent Password Reuse
                    </Label>
                    <Input
                      type="number"
                      value={formData.preventPasswordReuse}
                      min="0"
                      max="24"
                      disabled={!canSettingUpdate}
                      onChange={(e) =>
                        setFormData((prev) =>
                          prev
                            ? {
                                ...prev,
                                preventPasswordReuse: Number(e.target.value),
                              }
                            : prev,
                        )
                      }
                    />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-2">
                      Prevent reusing last {formData.preventPasswordReuse} passwords
                    </p>
                  </div>
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Allowed Special Characters
                    </Label>
                    <Input
                      type="text"
                      value={formData.allowedSpecialChars}
                      placeholder="!@#$%^&*()_+-=[]{}|;:,.<>?"
                      disabled={!canSettingUpdate || !formData.requireSpecialChars}
                      onChange={(e) =>
                        setFormData((prev) =>
                          prev
                            ? {
                                ...prev,
                                allowedSpecialChars: e.target.value,
                              }
                            : prev,
                        )
                      }
                    />
                    <p className="text-xs text-gray-500 dark:text-zinc-500 mt-2">
                      {formData.requireSpecialChars
                        ? "Define which special characters are allowed"
                        : "Enable special characters requirement first"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-gray-200 dark:border-zinc-800"></div>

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
                    <Switch
                      checked={formData.require2FA}
                      disabled={!canSettingUpdate}
                      onCheckedChange={(checked) =>
                        setFormData((prev) =>
                          prev ? { ...prev, require2FA: checked } : prev,
                        )
                      }
                    />
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Remember Trusted Devices
                    </Label>
                    <Select
                      disabled={!canSettingUpdate}
                      value={formData.rememberDeviceDuration}
                      onValueChange={(value) =>
                        setFormData((prev) =>
                          prev
                            ? { ...prev, rememberDeviceDuration: value }
                            : prev,
                        )
                      }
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
                  </div>
                </div>

                {formData.require2FA &&
                  !formData.allow2FAApp &&
                  !formData.allow2FASMS &&
                  !formData.allow2FAEmail && (
                    <Alert>
                      <AlertTriangle />
                      <AlertDescription>
                        Enable at least one authentication method below.
                      </AlertDescription>
                    </Alert>
                  )}

                <div className="grid md:grid-cols-2 gap-4">
                  <div>
                    <Label className="text-xs font-medium mb-2 block">
                      Authenticator App
                    </Label>
                    <Switch
                      checked={formData.allow2FAApp}
                      disabled={!canSettingUpdate}
                      onCheckedChange={(checked) =>
                        setFormData((prev) =>
                          prev ? { ...prev, allow2FAApp: checked } : prev,
                        )
                      }
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium mb-2 block">
                      SMS Verification
                    </Label>
                    <Switch
                      checked={formData.allow2FASMS}
                      disabled={!canSettingUpdate}
                      onCheckedChange={(checked) =>
                        setFormData((prev) =>
                          prev ? { ...prev, allow2FASMS: checked } : prev,
                        )
                      }
                    />
                  </div>
                  <div>
                    <Label className="text-xs font-medium mb-2 block">
                      Email Verification
                    </Label>
                    <Switch
                      checked={formData.allow2FAEmail}
                      disabled={!canSettingUpdate}
                      onCheckedChange={(checked) =>
                        setFormData((prev) =>
                          prev ? { ...prev, allow2FAEmail: checked } : prev,
                        )
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
