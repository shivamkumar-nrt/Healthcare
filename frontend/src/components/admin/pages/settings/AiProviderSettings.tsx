"use client";

import { useCallback, useEffect, useState } from "react";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { Check, RotateCcw, Info, Eye, EyeOff, ExternalLink, Loader2 } from "lucide-react";
import {
  settingsService,
  type AiProviderSettings as AiProviderSettingsData,
} from "@/services/settings.service";
import {
  SettingsSection,
  Divider,
  MASKED_SECRET,
} from "./PaymentGatewaySettings";

export type AiProvider = "anthropic" | "gemini";

export interface AiProviderForm {
  enabled: boolean;
  apiKey: string;
  apiKeyHint: string | null;
  /** Anthropic only. */
  model: string;
  maxOutputTokens: string;
  /** Gemini only. */
  apiVersion: string;
  transcribeModel: string;
  reportModel: string;
  structuredModel: string;
  labModel: string;
  transcribeMaxAttempts: string;
  transcribeFallbackModels: string;
}

export const INITIAL_AI_PROVIDER_FORM: AiProviderForm = {
  enabled: true,
  apiKey: "",
  apiKeyHint: null,
  model: "",
  maxOutputTokens: "",
  apiVersion: "",
  transcribeModel: "",
  reportModel: "",
  structuredModel: "",
  labModel: "",
  transcribeMaxAttempts: "",
  transcribeFallbackModels: "",
};

/**
 * Turns a blank numeric field back into null so the backend falls through to
 * its own default, and ignores anything non-numeric rather than sending NaN.
 */
export function toOptionalNumber(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** The masked placeholder must never be sent back as if it were a real key. */
export function toSubmittableSecret(value: string): string {
  return value === MASKED_SECRET ? "" : value.trim();
}

function ProviderCredentials({
  provider,
  value,
  onChange,
  readOnly = false,
}: {
  provider: AiProvider;
  value: AiProviderForm;
  onChange: (next: AiProviderForm) => void;
  readOnly?: boolean;
}) {
  const [showSecret, setShowSecret] = useState(false);
  const isAnthropic = provider === "anthropic";
  const providerLabel = isAnthropic ? "Anthropic" : "Google Gemini";
  const keyPrefix = isAnthropic ? "sk-ant-api03-..." : "AIza...";
  const docsUrl = isAnthropic
    ? "https://console.anthropic.com/settings/keys"
    : "https://aistudio.google.com/app/apikey";

  return (
    <>
      <SettingsSection
        title="API Credentials"
        description={`Enter the API key from your ${providerLabel} console. The key is encrypted before it is stored and is never sent back to this screen.`}
      >
        <div className="flex items-center gap-3 p-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <button
            type="button"
            disabled={readOnly}
            onClick={() => onChange({ ...value, enabled: !value.enabled })}
            className={`relative w-10 h-5 rounded-full transition-colors flex-shrink-0 ${
              value.enabled ? "bg-[var(--brand-primary)]" : "bg-gray-300 dark:bg-zinc-700"
            }`}
          >
            <span
              className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                value.enabled ? "left-5" : "left-0.5"
              }`}
            />
          </button>
          <div>
            <p className="text-xs font-medium text-gray-900 dark:text-white">
              {value.enabled ? "Enabled" : "Disabled"}
            </p>
            <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
              {value.enabled
                ? `${providerLabel} is available to AI features`
                : `${providerLabel} is switched off - features using it will report as unconfigured`}
            </p>
          </div>
          <span
            className={`ml-auto text-[0.625rem] font-medium px-2 py-0.5 rounded-full ${
              value.apiKeyHint
                ? "bg-green-100 dark:bg-green-950/40 text-green-700 dark:text-green-400"
                : "bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400"
            }`}
          >
            {value.apiKeyHint ? "CONFIGURED" : "NOT SET"}
          </span>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
              API Key
            </Label>
            <div className="relative">
              <Input
                disabled={readOnly}
                type={showSecret ? "text" : "password"}
                placeholder={keyPrefix}
                value={value.apiKey}
                onChange={(e) => onChange({ ...value, apiKey: e.target.value })}
                className="pr-10"
              />
              <button
                type="button"
                disabled={readOnly}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-zinc-200 transition-colors"
                onClick={() => setShowSecret((current) => !current)}
              >
                {showSecret ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-1">
              {value.apiKeyHint
                ? `Currently using ${value.apiKeyHint}. Leave unchanged to keep it.`
                : "No key stored yet - the platform is using the server environment value."}
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 p-3 rounded-md bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50">
          <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-blue-600 dark:text-blue-400" />
          <p className="text-xs text-blue-700 dark:text-blue-400/80 leading-relaxed flex-1">
            Create or rotate keys in the{" "}
            <span className="font-semibold">{providerLabel}</span> console. A
            saved key takes effect within 30 seconds - no redeploy needed.
          </p>
          <a
            href={docsUrl}
            target="_blank"
            rel="noreferrer"
            className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 text-xs flex-shrink-0"
          >
            Open console
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </SettingsSection>

      <Divider />

      {isAnthropic ? (
        <SettingsSection
          title="Model"
          description="Used for structured prescription extraction, clinical summaries, lab report extraction and conversational reporting. Leave blank to use the built-in default."
        >
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                Model
              </Label>
              <Input
                disabled={readOnly}
                placeholder="claude-sonnet-4-5"
                value={value.model}
                onChange={(e) => onChange({ ...value, model: e.target.value })}
              />
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                Max Output Tokens
              </Label>
              <Input
                disabled={readOnly}
                type="number"
                min={1024}
                max={200000}
                placeholder="4096"
                value={value.maxOutputTokens}
                onChange={(e) =>
                  onChange({ ...value, maxOutputTokens: e.target.value })
                }
              />
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-1">
                Between 1024 and 200000. Blank uses 4096.
              </p>
            </div>
          </div>
        </SettingsSection>
      ) : (
        <>
          <SettingsSection
            title="Models"
            description="Gemini is used per feature: transcription for consultation audio, and separate models for reporting, structured extraction and lab reports. Leave any field blank to use the built-in default."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Transcribe Model
                </Label>
                <Input
                  disabled={readOnly}
                  placeholder="gemini-2.5-flash"
                  value={value.transcribeModel}
                  onChange={(e) =>
                    onChange({ ...value, transcribeModel: e.target.value })
                  }
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Report Model
                </Label>
                <Input
                  disabled={readOnly}
                  placeholder="gemini-2.5-flash"
                  value={value.reportModel}
                  onChange={(e) =>
                    onChange({ ...value, reportModel: e.target.value })
                  }
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Structured Model
                </Label>
                <Input
                  disabled={readOnly}
                  placeholder="gemini-2.5-flash"
                  value={value.structuredModel}
                  onChange={(e) =>
                    onChange({ ...value, structuredModel: e.target.value })
                  }
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Lab Model
                </Label>
                <Input
                  disabled={readOnly}
                  placeholder="gemini-2.5-flash"
                  value={value.labModel}
                  onChange={(e) =>
                    onChange({ ...value, labModel: e.target.value })
                  }
                />
              </div>
            </div>
          </SettingsSection>

          <Divider />

          <SettingsSection
            title="Transcription Retries"
            description="How hard transcription tries before giving up. Fallback models are tried in order when the primary model is unavailable or rate-limited."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Max Attempts Per Model
                </Label>
                <Input
                  disabled={readOnly}
                  type="number"
                  min={1}
                  max={10}
                  placeholder="2"
                  value={value.transcribeMaxAttempts}
                  onChange={(e) =>
                    onChange({ ...value, transcribeMaxAttempts: e.target.value })
                  }
                />
              </div>
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Fallback Models
                </Label>
                <Input
                  disabled={readOnly}
                  placeholder="gemini-2.5-flash-lite,gemini-2.0-flash"
                  value={value.transcribeFallbackModels}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      transcribeFallbackModels: e.target.value,
                    })
                  }
                />
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-600 mt-1">
                  Comma-separated, tried in order.
                </p>
              </div>
            </div>
          </SettingsSection>

          <Divider />

          <SettingsSection
            title="API Version"
            description="The Generative Language API version used for every Gemini call. Only change this when Google deprecates the current one."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  API Version
                </Label>
                <Input
                  disabled={readOnly}
                  placeholder="v1beta"
                  value={value.apiVersion}
                  onChange={(e) =>
                    onChange({ ...value, apiVersion: e.target.value })
                  }
                />
              </div>
            </div>
          </SettingsSection>
        </>
      )}
    </>
  );
}

export function AiProviderSettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canSettingUpdate = can("setting", "update");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const [anthropicForm, setAnthropicForm] = useState<AiProviderForm>(
    INITIAL_AI_PROVIDER_FORM,
  );
  const [geminiForm, setGeminiForm] = useState<AiProviderForm>(
    INITIAL_AI_PROVIDER_FORM,
  );

  const applySettingsToForms = useCallback((data: AiProviderSettingsData) => {
    setAnthropicForm({
      ...INITIAL_AI_PROVIDER_FORM,
      enabled: data.anthropicEnabled,
      // A stored key shows as the masked placeholder; submitting it unchanged
      // is translated back to "" so the server keeps what it already has.
      apiKey: data.anthropicApiKeyConfigured ? MASKED_SECRET : "",
      apiKeyHint: data.anthropicApiKeyHint,
      model: data.anthropicModel || "",
      maxOutputTokens:
        data.anthropicMaxOutputTokens === null
          ? ""
          : String(data.anthropicMaxOutputTokens),
    });

    setGeminiForm({
      ...INITIAL_AI_PROVIDER_FORM,
      enabled: data.geminiEnabled,
      apiKey: data.geminiApiKeyConfigured ? MASKED_SECRET : "",
      apiKeyHint: data.geminiApiKeyHint,
      apiVersion: data.geminiApiVersion || "",
      transcribeModel: data.geminiTranscribeModel || "",
      reportModel: data.geminiReportModel || "",
      structuredModel: data.geminiStructuredModel || "",
      labModel: data.geminiLabModel || "",
      transcribeMaxAttempts:
        data.geminiTranscribeMaxAttempts === null
          ? ""
          : String(data.geminiTranscribeMaxAttempts),
      transcribeFallbackModels: data.geminiTranscribeFallbackModels || "",
    });
  }, []);

  useEffect(() => {
    const loadSettings = async () => {
      try {
        setLoading(true);
        const data = await settingsService.getAiProviderSettings();
        applySettingsToForms(data);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load AI provider settings",
        );
      } finally {
        setLoading(false);
      }
    };

    void loadSettings();
  }, [applySettingsToForms]);

  const handleSave = async () => {
    const anthropicMaxTokens = toOptionalNumber(anthropicForm.maxOutputTokens);
    if (anthropicMaxTokens === undefined) {
      toast.error("Enter a valid number for Anthropic max output tokens");
      return;
    }

    const geminiAttempts = toOptionalNumber(geminiForm.transcribeMaxAttempts);
    if (geminiAttempts === undefined) {
      toast.error("Enter a valid number for Gemini max attempts");
      return;
    }

    try {
      setSaving(true);
      const data = await settingsService.updateAiProviderSettings({
        anthropicEnabled: anthropicForm.enabled,
        anthropicApiKey: toSubmittableSecret(anthropicForm.apiKey),
        anthropicModel: anthropicForm.model.trim(),
        anthropicMaxOutputTokens: anthropicMaxTokens,
        geminiEnabled: geminiForm.enabled,
        geminiApiKey: toSubmittableSecret(geminiForm.apiKey),
        geminiApiVersion: geminiForm.apiVersion.trim(),
        geminiTranscribeModel: geminiForm.transcribeModel.trim(),
        geminiReportModel: geminiForm.reportModel.trim(),
        geminiStructuredModel: geminiForm.structuredModel.trim(),
        geminiLabModel: geminiForm.labModel.trim(),
        geminiTranscribeMaxAttempts: geminiAttempts,
        geminiTranscribeFallbackModels:
          geminiForm.transcribeFallbackModels.trim(),
      });
      applySettingsToForms(data);
      toast.success("AI provider settings saved successfully");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save AI provider settings",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setAnthropicForm(INITIAL_AI_PROVIDER_FORM);
    setGeminiForm(INITIAL_AI_PROVIDER_FORM);
    toast.info("Settings reset to defaults");
  };

  const tabFirst =
    "rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap";
  const tabMid =
    "rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap";

  return (
    <>
      <PageHeader
        title={activeTab.label}
        breadcrumbs={[
          { label: "Settings", onClick: () => undefined },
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
                  disabled: saving,
                },
                {
                  label: saving
                    ? "Saving..."
                    : loading
                      ? "Loading..."
                      : "Save Changes",
                  icon: saving || loading ? Loader2 : Check,
                  onClick: handleSave,
                  variant: "primary" as const,
                  disabled: saving || loading,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <Tabs defaultValue="anthropic" className="w-full">
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <TabsTrigger value="anthropic" className={tabFirst}>
                <span className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded flex items-center justify-center bg-[#d97757]/10 flex-shrink-0">
                    <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none">
                      <path
                        d="M4.2 14.5 8.6 4.2h2.4l4.4 10.3h-2.5l-.9-2.3H7.6l-.9 2.3H4.2Zm4.1-4.2h3.1L9.9 6.4 8.3 10.3Z"
                        fill="#d97757"
                      />
                    </svg>
                  </span>
                  Anthropic
                </span>
              </TabsTrigger>

              <TabsTrigger value="gemini" className={tabMid}>
                <span className="flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded flex items-center justify-center bg-[#4285F4]/10 flex-shrink-0">
                    <svg viewBox="0 0 20 20" className="w-3.5 h-3.5" fill="none">
                      <path
                        d="M10 2c.4 3.9 3.5 7 7.4 7.4v1.2c-3.9.4-7 3.5-7.4 7.4H8.8c-.4-3.9-3.5-7-7.4-7.4V9.4C5.3 9 8.4 5.9 8.8 2H10Z"
                        fill="#4285F4"
                      />
                    </svg>
                  </span>
                  Gemini
                </span>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="anthropic" className="mt-0 p-0">
              <ProviderCredentials
                provider="anthropic"
                value={anthropicForm}
                onChange={setAnthropicForm}
                readOnly={!canSettingUpdate}
              />
            </TabsContent>

            <TabsContent value="gemini" className="mt-0 p-0">
              <ProviderCredentials
                provider="gemini"
                value={geminiForm}
                onChange={setGeminiForm}
                readOnly={!canSettingUpdate}
              />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
