"use client";

import { useEffect } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Brain, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  AI_FEATURE_CATALOGUE,
  AI_FEATURE_KEYS,
  AI_REPORTING_DATA_SCOPES,
  settingsService,
  type AiFeatureKey,
  type AiReportingDataScope,
  type UpdateAiReportingSettingsDto,
} from "@/services/settings.service";
import { aiUsageService, type AiUsageSummary } from "@/services/ai-usage.service";
import { formatCurrencyAmount } from "@/lib/currency-format";
import {
  buildAiFeatureUsage,
  formatTokenCount,
  unattributedAiUsage,
} from "@/components/tenant/features/settings/ai-feature-usage.helpers";

const aiReportingSettingsSchema = z.object({
  enabled: z.boolean(),
  featureToggles: z.object({
    ai_prescription: z.boolean(),
    lab_extraction: z.boolean(),
    report_chat: z.boolean(),
    clinical_summary: z.boolean(),
    patient_journey: z.boolean(),
    patient_intake: z.boolean(),
    ipd_scribe: z.boolean(),
  }),
  dataScopes: z.object({
    overview: z.boolean(),
    revenue: z.boolean(),
    patients: z.boolean(),
    appointments: z.boolean(),
    lab: z.boolean(),
    pharmacy: z.boolean(),
    procedures: z.boolean(),
    communications: z.boolean(),
    audit: z.boolean(),
  }),
});

type AiReportingSettingsFormValues = z.infer<
  typeof aiReportingSettingsSchema
>;

const scopeCopy: Record<
  AiReportingDataScope,
  { label: string; description: string }
> = {
  overview: {
    label: "Overview",
    description: "Consolidated non-PHI KPIs and report trends.",
  },
  revenue: {
    label: "Revenue & Billing",
    description: "Invoices, collections, refunds, outstanding, and methods.",
  },
  patients: {
    label: "Patient Aggregates",
    description: "Counts, demographics, visits, and returning patient trends.",
  },
  appointments: {
    label: "Appointments",
    description: "Booking status, no-show, doctor, and department trends.",
  },
  lab: {
    label: "Lab",
    description: "Orders, tests, statuses, categories, and revenue signals.",
  },
  pharmacy: {
    label: "Pharmacy",
    description: "Sales, stock movement, medicines, suppliers, and purchase trends.",
  },
  procedures: {
    label: "Procedures",
    description: "Scheduled cases, room usage, packages, and resource signals.",
  },
  communications: {
    label: "Communications",
    description: "Call-center and support ticket activity summaries.",
  },
  audit: {
    label: "Audit",
    description: "Activity, login, and data-change reporting summaries.",
  },
};

function buildDefaultValues(): AiReportingSettingsFormValues {
  return {
    enabled: true,
    featureToggles: AI_FEATURE_KEYS.reduce(
      (state, feature) => {
        state[feature] = true;
        return state;
      },
      {} as Record<AiFeatureKey, boolean>,
    ),
    dataScopes: AI_REPORTING_DATA_SCOPES.reduce(
      (state, scope) => {
        state[scope] = true;
        return state;
      },
      {} as Record<AiReportingDataScope, boolean>,
    ),
  };
}

export function TenantAiReportingSettings() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  // Saving needs the settings update permission; without it the page is
  // read-only, so the Reset / Save buttons are hidden.
  const { can } = useAuth();
  const canUpdateSettings = can("settings.ai-reporting", "update");
  const form = useForm<AiReportingSettingsFormValues>({
    resolver: zodResolver(aiReportingSettingsSchema),
    defaultValues: buildDefaultValues(),
  });
  const {
    formState: { isDirty, isSubmitting },
    handleSubmit,
    reset,
    setValue,
    control,
  } = form;
  const enabled = useWatch({ control, name: "enabled" });
  const dataScopes = useWatch({ control, name: "dataScopes" });
  const featureToggles = useWatch({ control, name: "featureToggles" });
  /** What each feature has spent — loaded alongside the switches it belongs to. */
  const [usage, setUsage] = useState<AiUsageSummary | null>(null);
  const [usageError, setUsageError] = useState(false);

  useEffect(() => {
    aiUsageService
      .getTenantSummary()
      .then(setUsage)
      .catch(() => {
        // Usage is context beside the switches, not the point of the screen —
        // a failed read must not stop a clinic turning AI off.
        setUsageError(true);
      });
  }, []);

  useEffect(() => {
    settingsService
      .getAiReportingSettings()
      .then((settings) => {
        reset({
          enabled: settings.enabled,
          dataScopes: settings.dataScopes,
          featureToggles: settings.featureToggles,
        });
      })
      .catch((error: unknown) => {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load AI reporting settings",
        );
      });
  }, [reset]);

  const onSubmit = handleSubmit(async (values) => {
    const payload: UpdateAiReportingSettingsDto = {
      enabled: values.enabled,
      dataScopes: values.dataScopes,
      featureToggles: values.featureToggles,
    };
    const updated = await settingsService.updateAiReportingSettings(payload);
    reset({
      enabled: updated.enabled,
      dataScopes: updated.dataScopes,
      featureToggles: updated.featureToggles,
    });
    toast.success("AI reporting settings saved");
  });

  const featureUsage = buildAiFeatureUsage(usage);
  const unattributed = unattributedAiUsage(usage);

  const setAllScopes = (checked: boolean) => {
    for (const scope of AI_REPORTING_DATA_SCOPES) {
      setValue(`dataScopes.${scope}`, checked, {
        shouldDirty: true,
        shouldValidate: true,
      });
    }
  };

  return (
    <>
      <PageHeader
        title="AI Reporting"
        breadcrumbs={[
          { label: "Administration" },
          { label: "AI Reporting" },
        ]}
        actions={[
          ...(canUpdateSettings
            ? [
              {
                label: "Reset",
                icon: RotateCcw,
                onClick: () => reset(),
                variant: "outline" as const,
                disabled: !isDirty || isSubmitting,
              },
              {
                label: isSubmitting ? "Saving..." : "Save",
                icon: Save,
                onClick: onSubmit,
                variant: "default" as const,
                disabled: isSubmitting,
              },
            ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        {/* Where AI is used — one row per place this product calls a model,
            with its own switch and what it has spent. */}
        <section className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden">
          <div className="px-4 py-4 border-b border-gray-100 dark:border-zinc-800/50 flex flex-col gap-1">
            <h2 className="text-sm text-gray-900 dark:text-white font-semibold">
              Where AI is used
            </h2>
            <p className="text-xs text-gray-500 dark:text-zinc-400 max-w-3xl">
              Every place this clinic&apos;s AI runs, what it has cost so far,
              and a switch for each. Switching one off stops the call itself —
              the feature refuses rather than quietly falling back.
              {usageError
                ? " Usage figures could not be loaded."
                : " Figures cover the usage period reported on Billing → AI usage."}
            </p>
          </div>

          <div className="divide-y divide-gray-100 dark:divide-zinc-800/50">
            {AI_FEATURE_CATALOGUE.map((feature) => {
              const spend = featureUsage[feature.key];
              const on = featureToggles?.[feature.key] !== false;
              return (
                <div
                  key={feature.key}
                  className="px-4 py-3.5 flex flex-col gap-3 md:flex-row md:items-center md:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-gray-900 dark:text-white">
                        {feature.label}
                      </span>
                      <span className="rounded-full bg-gray-100 dark:bg-zinc-800 px-2 py-0.5 text-[0.6875rem] text-gray-600 dark:text-zinc-300">
                        {feature.surface}
                      </span>
                      {!on && (
                        <span className="rounded-full bg-rose-50 dark:bg-rose-900/20 px-2 py-0.5 text-[0.6875rem] font-medium text-rose-600 dark:text-rose-300">
                          Off
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 max-w-2xl leading-5">
                      {feature.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-5 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-semibold text-gray-900 dark:text-white tabular-nums">
                        {formatCurrencyAmount(spend?.totalCharge ?? 0, "INR")}
                      </div>
                      <div className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 tabular-nums">
                        {formatTokenCount(spend?.totalTokens ?? 0)} tokens ·{" "}
                        {spend?.requestCount ?? 0} calls
                      </div>
                    </div>
                    <Switch
                      checked={on}
                      aria-label={`${feature.label} AI`}
                      onCheckedChange={(checked) =>
                        setValue(`featureToggles.${feature.key}`, checked, {
                          shouldDirty: true,
                          shouldValidate: true,
                        })
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {unattributed.length > 0 && (
            <div className="px-4 py-3 border-t border-gray-100 dark:border-zinc-800/50 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
              Also recorded, outside these features:{" "}
              {unattributed
                .map(
                  (row) =>
                    `${row.key} (${formatTokenCount(row.totalTokens)} tokens)`,
                )
                .join(", ")}
              .
            </div>
          )}
        </section>

        <form
          className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden"
          onSubmit={onSubmit}
        >
          <div className="px-4 py-4 border-b border-gray-100 dark:border-zinc-800/50 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-300 flex items-center justify-center">
                <Brain className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm text-gray-900 dark:text-white font-semibold">
                  AI report data access
                </h2>
                <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 max-w-3xl">
                  Controls which non-PHI report scopes can be used by AI
                  insights. Patient identity fields are excluded server-side.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-gray-600 dark:text-zinc-300">
                Enabled
              </span>
              <Switch
                checked={enabled}
                onCheckedChange={(checked) =>
                  setValue("enabled", checked, {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              />
            </div>
          </div>

          <div className="px-4 py-3 border-b border-gray-100 dark:border-zinc-800/50 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-gray-600 dark:text-zinc-300">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Only aggregate and pseudonymous report data is allowed.</span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAllScopes(true)}
              >
                Select all
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAllScopes(false)}
              >
                Clear
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-0">
            {AI_REPORTING_DATA_SCOPES.map((scope) => (
              <label
                key={scope}
                className="p-4 border-b md:border-r border-gray-100 dark:border-zinc-800/50 flex items-start gap-3 cursor-pointer"
              >
                <Checkbox
                  checked={Boolean(dataScopes?.[scope])}
                  disabled={!enabled}
                  onCheckedChange={(checked) =>
                    setValue(`dataScopes.${scope}`, checked === true, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                />
                <span>
                  <span className="block text-sm font-medium text-gray-900 dark:text-white">
                    {scopeCopy[scope].label}
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-zinc-400 mt-1 leading-5">
                    {scopeCopy[scope].description}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </form>
      </div>
    </>
  );
}
