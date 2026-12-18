"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useEffect, useMemo, useState } from "react";
import {
  Edit,
  DollarSign,
  Users,
  HardDrive,
  Calendar,
  TrendingUp,
  CheckCircle,
  Package,
  ChevronDown,
  ChevronRight,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { useParams, useRouter } from "next/navigation";
import { plansService, type PlanEntity } from "@/services/plans.service";
import { featuresService, type FeatureEntity } from "@/services/features.service";
import { groupFeaturesByCategory } from "@/lib/feature-categories";
import {
  subscriptionsService,
  type SubscriptionEntity,
} from "@/services/subscriptions.service";
import { useTheme } from "@/contexts/ThemeContext";

interface DisplaySubFeature {
  id: string;
  name: string;
  description: string;
  status: string;
}

interface DisplayFeatureGroup {
  id: number;
  name: string;
  description: string;
  subFeatures: DisplaySubFeature[];
}

export function ViewPlanPage() {
  const router = useRouter();
  const params = useParams();
  const idParam = params?.id;
  const id = Array.isArray(idParam) ? idParam[idParam.length - 1] : idParam;
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canPlanUpdate = can("plan", "update");
  const { currencySymbol } = useTheme();

  const [activeTab, setActiveTab] = useState("features");
  const [expandedFeatures, setExpandedFeatures] = useState<number[]>([]);
  const [plan, setPlan] = useState<PlanEntity | null>(null);
  const [allFeatures, setAllFeatures] = useState<FeatureEntity[]>([]);
  const [subscribers, setSubscribers] = useState<SubscriptionEntity[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchPlan = async () => {
      if (!id) {
        setPlan(null);
        setError("Invalid plan id");
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        setError(null);
        const [planResponse, featuresResponse, subscribersResponse] =
          await Promise.all([
            plansService.getPlanById(id),
            featuresService.getFeatures({}, { page: 1, pageSize: 500 }),
            subscriptionsService.getSubscriptions(
              { planId: id },
              { page: 1, pageSize: 100 },
              { field: "createdAt", direction: "DESC" },
            ),
          ]);
        setPlan(planResponse);
        setAllFeatures(featuresResponse.data);
        setSubscribers(subscribersResponse.data);
      } catch (err) {
        setPlan(null);
        setSubscribers([]);
        setError(err instanceof Error ? err.message : "Failed to load plan");
      } finally {
        setIsLoading(false);
      }
    };

    void fetchPlan();
  }, [id]);

  const displayFeatureGroups = useMemo<DisplayFeatureGroup[]>(() => {
    if (!allFeatures.length) return [];

    // Same module-ordered taxonomy the plan editor uses, so a plan reads the
    // same way whether you are building it or reviewing it.
    return groupFeaturesByCategory(allFeatures).map(
      ({ category, features }, index) => ({
        id: index + 1,
        name: category.label,
        description:
          category.description || `Selected features under ${category.label}.`,
        subFeatures: features.map((feature) => ({
          id: feature.id,
          name: feature.title,
          description: feature.description || "No description",
          status: "active" as const,
        })),
      }),
    );
  }, [allFeatures]);

  const selectedFeatures: { [featureId: number]: string[] } = useMemo(() => {
    const selectedFeatureIdSet = new Set((plan?.features ?? []).map((f) => f.id));
    const selected: { [featureId: number]: string[] } = {};
    for (const feature of displayFeatureGroups) {
      selected[feature.id] = feature.subFeatures
        .filter((subFeature) => selectedFeatureIdSet.has(subFeature.id))
        .map((subFeature) => subFeature.id);
    }
    return selected;
  }, [displayFeatureGroups, plan?.features]);

  const durationOptions = useMemo(() => {
    if (!plan) return [];

    const basePrice = Number(plan.basePrice || 0);
    return plan.durationOptions?.length > 0
      ? plan.durationOptions.map((option, index) => ({
          id: String(index + 1),
          duration: option.durationMonths,
          pricePerMonth: option.pricePerMonth.toString(),
        }))
      : [
          {
            id: "1",
            duration: 1,
            pricePerMonth: basePrice.toString(),
          },
        ];
  }, [plan]);

  const toggleFeatureExpanded = (featureId: number) => {
    setExpandedFeatures((prev) =>
      prev.includes(featureId)
        ? prev.filter((item) => item !== featureId)
        : [...prev, featureId],
    );
  };

  const isFeatureFullySelected = (feature: DisplayFeatureGroup) => {
    const selected = selectedFeatures[feature.id] || [];
    return selected.length === feature.subFeatures.length;
  };

  const isFeaturePartiallySelected = (feature: DisplayFeatureGroup) => {
    const selected = selectedFeatures[feature.id] || [];
    return selected.length > 0 && selected.length < feature.subFeatures.length;
  };

  const calculateTotalPrice = (pricePerMonth: string) => {
    const price = parseFloat(pricePerMonth);
    if (Number.isNaN(price)) return "--";
    return price.toFixed(2);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-sm text-gray-600 dark:text-zinc-400">Loading plan...</div>
      </div>
    );
  }

  if (!plan || error) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-gray-900 dark:text-white mb-2">
            Plan Not Found
          </h2>
          <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">
            {error || "The plan you're looking for doesn't exist."}
          </p>
          <Button onClick={() => router.push("/plans")}>Back to Plans</Button>
        </div>
      </div>
    );
  }

  const createdDate = plan.createdAt
    ? new Date(plan.createdAt).toISOString().slice(0, 10)
    : "N/A";
  const status = plan.isActive ? "active" : "inactive";
  const revenue = `${currencySymbol}${Number(plan.totalRevenue || 0).toLocaleString()}`;
  const formatDate = (value?: string | null): string => {
    if (!value) return "-";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "-";
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };
  const planUsers =
    Number(plan.usersLimit ?? 0) === 0
      ? "Unlimited"
      : Number(plan.usersLimit ?? 0).toLocaleString();
  const planStorage =
    plan.storageLimitGb === -1 || plan.storageLimitGb === null
      ? "Unlimited"
      : `${plan.storageLimitGb} GB`;

  return (
    <>
      <PageHeader
        title="Plan Details"
        breadcrumbs={[
          {
            label: "Plans",
            onClick: () => router.push("/plans"),
          },
          { label: plan.name },
        ]}
        actions={[
          ...(canPlanUpdate
            ? [
                {
                  label: "Edit Plan",
                  icon: Edit,
                  onClick: () => router.push(`/plans/${plan.id}/edit`),
                  variant: "primary" as const,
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
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <div
                className="w-20 h-20 rounded-lg flex items-center justify-center text-white font-bold text-3xl flex-shrink-0"
                style={{ backgroundColor: plan.color || "var(--brand-primary)" }}
              >
                {plan.name.charAt(0)}
              </div>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2 className="text-xl font-semibold text-gray-900 dark:text-white">
                    {plan.name}
                  </h2>
                  <Badge
                    className={
                      status === "active"
                        ? "bg-green-500/10 text-green-600 dark:text-green-400 hover:bg-green-500/20 w-fit"
                        : "bg-gray-500/10 text-gray-600 dark:text-gray-400 hover:bg-gray-500/20 w-fit"
                    }
                  >
                    {status === "active" ? (
                      <CheckCircle className="w-3 h-3 mr-1" />
                    ) : (
                      <Package className="w-3 h-3 mr-1" />
                    )}
                    {status.charAt(0).toUpperCase() + status.slice(1)}
                  </Badge>
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 mb-3">
                  {plan.description || "N/A"}
                </p>
                <div className="flex flex-wrap gap-4 text-sm">
                  <div className="flex items-center gap-1.5 text-gray-600 dark:text-zinc-400">
                    <Calendar className="w-4 h-4" />
                    <span>Created {createdDate}</span>
                  </div>
                  {plan.type === "custom" && (
                    <div className="flex items-center gap-1.5 text-gray-600 dark:text-zinc-400">
                      <Building2 className="w-4 h-4" />
                      <span>Assigned to {plan.tenantName ?? "no tenant"}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Plan Statistics
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-2">
                  <TrendingUp className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                    Total Subscriptions
                  </span>
                </div>
                <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                  {Number(plan.totalSubscriptions ?? 0).toLocaleString()}
                </p>
              </div>

              <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-2">
                  <DollarSign className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <span className="text-xs text-gray-600 dark:text-zinc-400">
                    Total Revenue
                  </span>
                </div>
                <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                  {revenue}
                </p>
              </div>

              <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-2">
                  <Users className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <span className="text-xs text-gray-600 dark:text-zinc-400">User Limit</span>
                </div>
                <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                  {Number(plan.usersLimit ?? 0) === 0
                    ? "Unlimited"
                    : Number(plan.usersLimit ?? 0).toLocaleString()}
                </p>
              </div>

              <div className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
                <div className="flex items-center gap-2 mb-2">
                  <HardDrive className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                  <span className="text-xs text-gray-600 dark:text-zinc-400">Storage</span>
                </div>
                <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                  {plan.storageLimitGb === -1 || plan.storageLimitGb === null
                    ? "Unlimited"
                    : `${plan.storageLimitGb} GB`}
                </p>
              </div>
            </div>
          </div>

          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
              <TabsTrigger
                value="features"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
              >
                Included Features
              </TabsTrigger>
              <TabsTrigger
                value="pricing"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Duration & Pricing
              </TabsTrigger>
              <TabsTrigger
                value="subscribers"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:last:border-r-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Subscribers
              </TabsTrigger>
            </TabsList>

            <TabsContent value="features" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="space-y-3">
                  {displayFeatureGroups.map((feature) => {
                    return (
                      <div key={feature.id} className="space-y-2">
                        <div
                          className="flex items-start sm:items-center gap-2 sm:gap-3 p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 cursor-pointer hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
                          onClick={() => toggleFeatureExpanded(feature.id)}
                        >
                          <Checkbox
                            checked={
                              isFeatureFullySelected(feature)
                                ? true
                                : isFeaturePartiallySelected(feature)
                                  ? "indeterminate"
                                  : false
                            }
                            className="flex-shrink-0 pointer-events-none"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                              <span className="text-sm font-medium text-gray-900 dark:text-white">
                                {feature.name}
                              </span>
                              <span className="text-xs text-gray-500 dark:text-zinc-500">
                                ({selectedFeatures[feature.id]?.length || 0}/
                                {feature.subFeatures.length} features)
                              </span>
                            </div>
                            <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5 line-clamp-2 sm:line-clamp-1">
                              {feature.description}
                            </p>
                          </div>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleFeatureExpanded(feature.id);
                            }}
                            className="flex-shrink-0 p-1 hover:bg-gray-200 dark:hover:bg-zinc-700 rounded"
                          >
                            {expandedFeatures.includes(feature.id) ? (
                              <ChevronDown className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                            )}
                          </button>
                        </div>

                        {expandedFeatures.includes(feature.id) && (
                          <div className="ml-4 sm:ml-6 pl-3 sm:pl-4 border-l-2 border-gray-200 dark:border-zinc-800 space-y-2">
                            {feature.subFeatures.map((subFeature) => {
                              const isSelected =
                                selectedFeatures[feature.id]?.includes(subFeature.id) ||
                                false;

                              return (
                                <div
                                  key={subFeature.id}
                                  className="flex items-start gap-2 sm:gap-3 p-2 rounded bg-gray-50 dark:bg-zinc-900"
                                >
                                  <Checkbox
                                    checked={isSelected}
                                    className="flex-shrink-0 pointer-events-none"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                                      <span className="text-sm text-gray-900 dark:text-white">
                                        {subFeature.name}
                                      </span>
                                      {subFeature.status === "beta" && (
                                        <span className="text-xs px-1.5 py-0.5 rounded bg-yellow-100 dark:bg-yellow-900/20 text-yellow-800 dark:text-yellow-400 w-fit">
                                          Beta
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                                      {subFeature.description}
                                    </p>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="pricing" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="space-y-6">
                  <div>
                    <div className="mb-3">
                      <Label className="text-xs font-medium text-gray-900 dark:text-white">
                        Available Duration Options
                      </Label>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {durationOptions.map((option, index) => (
                        <div
                          key={option.id}
                          className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800"
                        >
                          <div className="flex items-start justify-between mb-3">
                            <span className="text-xs font-medium text-gray-500 dark:text-zinc-500">
                              Option {index + 1}
                            </span>
                          </div>

                          <div className="space-y-3">
                            <div>
                              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-1.5 block">
                                Duration (months)
                              </Label>
                              <div className="px-3 py-2 rounded-lg bg-white dark:bg-black border border-gray-200 dark:border-zinc-800">
                                <p className="text-sm text-gray-900 dark:text-white">
                                  {option.duration}
                                </p>
                              </div>
                            </div>

                            <div>
                              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-1.5 block">
                                Price
                              </Label>
                              <div className="px-3 py-2 rounded-lg bg-white dark:bg-black border border-gray-200 dark:border-zinc-800">
                                <p className="text-sm text-gray-900 dark:text-white">
                                  {currencySymbol}
                                  {option.pricePerMonth}
                                </p>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center justify-between pt-3 mt-3 border-t border-gray-200 dark:border-zinc-800">
                            <span className="text-xs text-gray-600 dark:text-zinc-400">
                              Total upfront
                            </span>
                            <span className="text-sm font-semibold text-gray-900 dark:text-white">
                              {currencySymbol}
                              {calculateTotalPrice(option.pricePerMonth)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="subscribers" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead className="bg-gray-50 dark:bg-zinc-900 border-b border-gray-200 dark:border-zinc-800">
                        <tr>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-600 dark:text-zinc-400">
                            Tenant
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-600 dark:text-zinc-400">
                            Status
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-600 dark:text-zinc-400">
                            Users
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-600 dark:text-zinc-400">
                            Storage
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-600 dark:text-zinc-400">
                            Last Active
                          </th>
                          <th className="px-4 py-3 text-left text-xs font-medium text-gray-600 dark:text-zinc-400">
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-200 dark:divide-zinc-800">
                        {subscribers.length > 0 ? (
                          subscribers.map((subscription) => (
                            <tr key={subscription.id}>
                              <td className="px-4 py-3 text-sm font-medium text-gray-900 dark:text-white">
                                {subscription.tenantName}
                              </td>
                              <td className="px-4 py-3">
                                <Badge
                                  className={
                                    subscription.status === "active"
                                      ? "bg-green-500/10 text-green-600 dark:text-green-400"
                                      : "bg-gray-500/10 text-gray-600 dark:text-gray-400"
                                  }
                                >
                                  {subscription.status.charAt(0).toUpperCase() +
                                    subscription.status.slice(1)}
                                </Badge>
                              </td>
                              <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">
                                {planUsers}
                              </td>
                              <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">
                                {planStorage}
                              </td>
                              <td className="px-4 py-3 text-sm text-gray-600 dark:text-zinc-400">
                                {formatDate(subscription.createdDate)}
                              </td>
                              <td className="px-4 py-3">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    router.push(
                                      `/subscriptions/${subscription.id}`,
                                    )
                                  }
                                >
                                  View
                                </Button>
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-4 py-8 text-center text-sm text-gray-600 dark:text-zinc-400"
                            >
                              No subscribers found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
