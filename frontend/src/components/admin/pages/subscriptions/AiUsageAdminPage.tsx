"use client";

import { useEffect, useMemo, useState } from "react";
import { Bot, Coins, Cpu, RefreshCw, Save } from "lucide-react";
import { toast } from "sonner";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import {
  aiUsageService,
  type AiModelPricing,
  type AiUsageEvent,
  type AiUsageSummary,
} from "@/services/ai-usage.service";

const EMPTY_SUMMARY: AiUsageSummary = {
  totals: {
    aiCreditsIncluded: 0,
    creditUnitsUsed: 0,
    remainingCredits: 0,
    totalCharge: 0,
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    requestCount: 0,
  },
  byDate: [],
  byProvider: [],
  byModel: [],
  byPurpose: [],
};

function formatAmount(value: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 6,
  }).format(value);
}

function formatNumber(value: number) {
  return value.toLocaleString("en-IN");
}

function Metric({ label, value, icon: Icon }: { label: string; value: string; icon: typeof Bot }) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs text-gray-500 dark:text-zinc-400 font-medium">
          {label}
        </span>
        <Icon className="w-4 h-4 text-[var(--brand-primary)]" />
      </div>
      <div className="text-xl font-bold text-gray-900 dark:text-white">
        {value}
      </div>
    </div>
  );
}

export function AiUsageAdminPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canAiUsageUpdate = can("ai_usage", "update");
  const [summary, setSummary] = useState<AiUsageSummary>(EMPTY_SUMMARY);
  const [events, setEvents] = useState<AiUsageEvent[]>([]);
  const [pricing, setPricing] = useState<AiModelPricing[]>([]);
  const [loading, setLoading] = useState(false);

  const loadUsage = async () => {
    try {
      setLoading(true);
      const [nextSummary, nextEvents, nextPricing] = await Promise.all([
        aiUsageService.getAdminSummary(),
        aiUsageService.getAdminEvents({ limit: 20 }),
        aiUsageService.listPricing(),
      ]);
      setSummary(nextSummary);
      setEvents(nextEvents.items);
      setPricing(nextPricing);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load AI usage",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsage();
  }, []);

  const primaryCurrency = useMemo(
    () => pricing.find((row) => row.currency)?.currency ?? "USD",
    [pricing],
  );

  const updatePricingField = (
    id: string,
    field: keyof Pick<
      AiModelPricing,
      | "inputTokenRatePerMillion"
      | "outputTokenRatePerMillion"
      | "fixedRequestCharge"
    >,
    value: string,
  ) => {
    const numeric = Number(value);
    setPricing((rows) =>
      rows.map((row) =>
        row.id === id && Number.isFinite(numeric)
          ? { ...row, [field]: numeric }
          : row,
      ),
    );
  };

  const savePricing = async (row: AiModelPricing) => {
    try {
      const saved = await aiUsageService.updatePricing(row.id, {
        currency: row.currency,
        inputTokenRatePerMillion: row.inputTokenRatePerMillion,
        outputTokenRatePerMillion: row.outputTokenRatePerMillion,
        fixedRequestCharge: row.fixedRequestCharge,
        isActive: row.isActive,
      });
      setPricing((rows) => rows.map((item) => (item.id === row.id ? saved : item)));
      toast.success("AI pricing updated");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update AI pricing",
      );
    }
  };

  return (
    <>
      <PageHeader
        title="AI Usage"
        breadcrumbs={[{ label: "Subscriptions" }, { label: "AI Usage" }]}
        actions={[
          {
            label: loading ? "Refreshing" : "Refresh",
            icon: RefreshCw,
            onClick: () => void loadUsage(),
            variant: "outline",
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Metric
            label="AI Requests"
            value={formatNumber(summary.totals.requestCount)}
            icon={Bot}
          />
          <Metric
            label="Total Tokens"
            value={formatNumber(summary.totals.totalTokens)}
            icon={Cpu}
          />
          <Metric
            label="Credit Units"
            value={summary.totals.creditUnitsUsed.toFixed(4)}
            icon={Coins}
          />
          <Metric
            label="Charges"
            value={formatAmount(summary.totals.totalCharge, primaryCurrency)}
            icon={Coins}
          />
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
              Model pricing
            </h2>
            <Badge variant="outline">{pricing.length} models</Badge>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-zinc-900 text-xs text-gray-500 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Provider</th>
                  <th className="px-4 py-2 text-left font-medium">Model</th>
                  <th className="px-4 py-2 text-right font-medium">Input / 1M</th>
                  <th className="px-4 py-2 text-right font-medium">Output / 1M</th>
                  <th className="px-4 py-2 text-right font-medium">Fixed</th>
                  {canAiUsageUpdate && (
                    <th className="px-4 py-2 text-right font-medium">Action</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {pricing.map((row) => (
                  <tr key={row.id} className="border-t border-gray-100 dark:border-zinc-900">
                    <td className="px-4 py-3 text-gray-900 dark:text-white">{row.provider}</td>
                    <td className="px-4 py-3 text-gray-700 dark:text-zinc-300">{row.model}</td>
                    <td className="px-4 py-3">
                      <Input
                        className="h-8 text-right"
                        value={row.inputTokenRatePerMillion}
                        readOnly={!canAiUsageUpdate}
                        type="number"
                        min="0"
                        step="0.000001"
                        onChange={(event) =>
                          updatePricingField(row.id, "inputTokenRatePerMillion", event.target.value)
                        }
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Input
                        className="h-8 text-right"
                        value={row.outputTokenRatePerMillion}
                        readOnly={!canAiUsageUpdate}
                        type="number"
                        min="0"
                        step="0.000001"
                        onChange={(event) =>
                          updatePricingField(row.id, "outputTokenRatePerMillion", event.target.value)
                        }
                      />
                    </td>
                    <td className="px-4 py-3">
                      <Input
                        className="h-8 text-right"
                        value={row.fixedRequestCharge}
                        readOnly={!canAiUsageUpdate}
                        type="number"
                        min="0"
                        step="0.000001"
                        onChange={(event) =>
                          updatePricingField(row.id, "fixedRequestCharge", event.target.value)
                        }
                      />
                    </td>
                    {canAiUsageUpdate && (
                      <td className="px-4 py-3 text-right">
                        <Button size="sm" onClick={() => void savePricing(row)}>
                          <Save className="w-3.5 h-3.5 mr-1" />
                          Save
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800">
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">
              Latest usage events
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-zinc-900 text-xs text-gray-500 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Tenant</th>
                  <th className="px-4 py-2 text-left font-medium">Purpose</th>
                  <th className="px-4 py-2 text-left font-medium">Model</th>
                  <th className="px-4 py-2 text-right font-medium">Tokens</th>
                  <th className="px-4 py-2 text-right font-medium">Charge</th>
                  <th className="px-4 py-2 text-left font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id} className="border-t border-gray-100 dark:border-zinc-900">
                    <td className="px-4 py-3 text-gray-900 dark:text-white">{event.tenantName ?? event.tenantId}</td>
                    <td className="px-4 py-3 text-gray-700 dark:text-zinc-300">{event.purpose.replaceAll("_", " ")}</td>
                    <td className="px-4 py-3 text-gray-700 dark:text-zinc-300">{event.provider} / {event.model}</td>
                    <td className="px-4 py-3 text-right text-gray-700 dark:text-zinc-300">{formatNumber(event.totalTokens)}</td>
                    <td className="px-4 py-3 text-right text-gray-700 dark:text-zinc-300">{formatAmount(event.totalCharge, event.currency)}</td>
                    <td className="px-4 py-3">
                      <Badge variant={event.status === "success" ? "default" : "destructive"}>
                        {event.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
                {!events.length && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-gray-500 dark:text-zinc-400">
                      No AI usage has been recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
