"use client";

import { useRouter, useParams } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  RotateCcw,
  Plus,
  X,
  Loader2,
  ChevronDown,
  ChevronRight,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { plansService } from "@/services/plans.service";
import { tenantsService } from "@/services/tenants.service";
import { featuresService, type FeatureEntity } from "@/services/features.service";
import { groupFeaturesByCategory } from "@/lib/feature-categories";
import {
  DUPLICATE_DURATION_MESSAGE,
  findDuplicateDurations,
  isDuplicateDurationError,
} from "@/lib/plan-duration-options";
import {
  resolveStorageLimit,
  toStorageLimitFormState,
} from "@/lib/plan-storage-limit";
import { useTheme } from "@/contexts/ThemeContext";

interface DurationOption {
  id: string;
  duration: number;
  pricePerMonth: string;
}

const DEFAULT_DURATION_OPTIONS: DurationOption[] = [
  { id: "1", duration: 1, pricePerMonth: "" },
  { id: "2", duration: 6, pricePerMonth: "" },
  { id: "3", duration: 12, pricePerMonth: "" },
];

const parseNumberOrDefault = (value: string, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export function CreatePlanPage() {
  const router = useRouter();
  const params = useParams<{ id?: string }>();
  const planId = params?.id;
  const isEditMode = Boolean(planId);
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { currencySymbol } = useTheme();

  const [activeTab, setActiveTab] = useState("features");
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [applyToExistingSubscribers, setApplyToExistingSubscribers] =
    useState(false);
  const [removeFromExistingSubscribers, setRemoveFromExistingSubscribers] =
    useState(false);

  const [features, setFeatures] = useState<FeatureEntity[]>([]);
  const [tenantOptions, setTenantOptions] = useState<
    Array<{ id: string; name: string; slug: string }>
  >([]);

  const [formData, setFormData] = useState({
    name: "",
    description: "",
    type: "standard" as "standard" | "custom",
    tenantId: "",
    isActive: true,
    usersLimit: "0",
    branchesLimit: "1",
    storageLimitGb: "",
    storageUnlimited: false,
    aiCreditsIncluded: "0",
  });

  const [selectedFeatureIds, setSelectedFeatureIds] = useState<string[]>([]);
  const [expandedCategories, setExpandedCategories] = useState<string[]>([]);
  const [featureSearch, setFeatureSearch] = useState("");
  const [durationOptions, setDurationOptions] = useState<DurationOption[]>(
    DEFAULT_DURATION_OPTIONS,
  );
  const [durationServerError, setDurationServerError] = useState<string | null>(
    null,
  );
  const [storageError, setStorageError] = useState<string | null>(null);
  const duplicateDurations = useMemo(
    () => findDuplicateDurations(durationOptions),
    [durationOptions],
  );

  // Categories are the modules the clinic will see in its own sidebar, in the
  // same order — so picking features reads as "which modules is this plan
  // getting?" rather than an alphabetical wall of checkboxes.
  const featureGroups = useMemo(
    () => groupFeaturesByCategory(features),
    [features],
  );

  const normalizedFeatureSearch = featureSearch.trim().toLowerCase();

  const visibleFeatureGroups = useMemo(() => {
    if (!normalizedFeatureSearch) {
      return featureGroups;
    }

    return featureGroups
      .map((group) => ({
        ...group,
        features: group.features.filter((feature) =>
          [
            feature.title,
            feature.description ?? "",
            group.category.label,
          ].some((field) =>
            field.toLowerCase().includes(normalizedFeatureSearch),
          ),
        ),
      }))
      .filter((group) => group.features.length > 0);
  }, [featureGroups, normalizedFeatureSearch]);

  const selectedFeatureCount = useMemo(
    () =>
      features.filter((feature) => selectedFeatureIds.includes(feature.id))
        .length,
    [features, selectedFeatureIds],
  );

  useEffect(() => {
    const load = async () => {
      try {
        setIsLoading(true);
        setSubmitError(null);

        const [featureResponse, tenants, existingPlan] = await Promise.all([
          featuresService.getFeatures({}, { page: 1, pageSize: 500 }),
          tenantsService.getTenantOptions(),
          isEditMode && planId
            ? plansService.getPlanById(planId)
            : Promise.resolve(null),
        ]);

        setFeatures(featureResponse.data.filter((feature) => feature.isActive));
        setTenantOptions(
          tenants.map((tenant) => ({
            id: tenant.id,
            name: tenant.name,
            slug: tenant.slug,
          })),
        );

        if (existingPlan) {
          setFormData({
            name: existingPlan.name,
            description: existingPlan.description || "",
            type: existingPlan.type === "custom" ? "custom" : "standard",
            // Older custom plans were saved on the platform's own tenant;
            // leave the pick empty so a real clinic is chosen.
            tenantId: tenants.some((tenant) => tenant.id === existingPlan.tenantId)
              ? (existingPlan.tenantId ?? "")
              : "",
            isActive: existingPlan.isActive,
            usersLimit: String(existingPlan.usersLimit ?? 0),
            branchesLimit: String(existingPlan.branchesLimit ?? 1),
            ...toStorageLimitFormState(existingPlan.storageLimitGb),
            aiCreditsIncluded: String(existingPlan.aiCreditsIncluded ?? 0),
          });
          setSelectedFeatureIds(existingPlan.features.map((feature) => feature.id));
          if (existingPlan.durationOptions?.length) {
            setDurationOptions(
              existingPlan.durationOptions.map((option, index) => ({
                id: String(index + 1),
                duration: option.durationMonths,
                pricePerMonth: String(option.pricePerMonth),
              })),
            );
          }
        } else {
          setFormData({
            name: "",
            description: "",
            type: "standard",
            tenantId: "",
            isActive: true,
            usersLimit: "0",
            branchesLimit: "1",
            storageLimitGb: "",
            storageUnlimited: false,
            aiCreditsIncluded: "0",
          });
          setSelectedFeatureIds([]);
          setDurationOptions(DEFAULT_DURATION_OPTIONS);
        }
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : "Failed to load plan form");
      } finally {
        setIsLoading(false);
      }
    };

    void load();
  }, [isEditMode, planId]);

  const handleReset = () => {
    if (isEditMode) {
      router.refresh();
      return;
    }

    setFormData({
      name: "",
      description: "",
      type: "standard",
      tenantId: "",
      isActive: true,
      usersLimit: "0",
      branchesLimit: "1",
      storageLimitGb: "",
      storageUnlimited: false,
      aiCreditsIncluded: "0",
    });
    setSelectedFeatureIds([]);
    setExpandedCategories([]);
    setDurationOptions(DEFAULT_DURATION_OPTIONS);
  };

  const toggleFeature = (featureId: string) => {
    setSelectedFeatureIds((prev) =>
      prev.includes(featureId)
        ? prev.filter((id) => id !== featureId)
        : [...prev, featureId],
    );
  };

  const toggleCategoryExpanded = (category: string) => {
    setExpandedCategories((prev) =>
      prev.includes(category)
        ? prev.filter((item) => item !== category)
        : [...prev, category],
    );
  };

  const isCategoryFullySelected = (items: FeatureEntity[]) =>
    items.length > 0 && items.every((item) => selectedFeatureIds.includes(item.id));

  const isCategoryPartiallySelected = (items: FeatureEntity[]) =>
    items.some((item) => selectedFeatureIds.includes(item.id)) &&
    !isCategoryFullySelected(items);

  const toggleCategorySelection = (items: FeatureEntity[]) => {
    const itemIds = items.map((item) => item.id);
    const fullySelected = isCategoryFullySelected(items);

    setSelectedFeatureIds((prev) => {
      if (fullySelected) {
        return prev.filter((id) => !itemIds.includes(id));
      }

      return [...new Set([...prev, ...itemIds])];
    });
  };

  const expandAllCategories = () => {
    setExpandedCategories(
      visibleFeatureGroups.map((group) => group.category.slug),
    );
  };

  const collapseAllCategories = () => setExpandedCategories([]);

  // Bulk actions act on what is currently visible, so a search narrows their
  // blast radius instead of silently touching the whole catalogue.
  const selectAllVisibleFeatures = () => {
    const visibleIds = visibleFeatureGroups.flatMap((group) =>
      group.features.map((feature) => feature.id),
    );
    setSelectedFeatureIds((prev) => [...new Set([...prev, ...visibleIds])]);
  };

  const clearVisibleFeatures = () => {
    const visibleIds = new Set(
      visibleFeatureGroups.flatMap((group) =>
        group.features.map((feature) => feature.id),
      ),
    );
    setSelectedFeatureIds((prev) => prev.filter((id) => !visibleIds.has(id)));
  };

  const addDurationOption = () => {
    setDurationOptions((prev) => [
      ...prev,
      { id: Date.now().toString(), duration: 1, pricePerMonth: "" },
    ]);
  };

  const removeDurationOption = (id: string) => {
    setDurationOptions((prev) => prev.filter((opt) => opt.id !== id));
    setDurationServerError(null);
  };

  const updateDurationOption = (
    id: string,
    field: keyof DurationOption,
    value: string | number,
  ) => {
    setDurationOptions((prev) =>
      prev.map((opt) => (opt.id === id ? { ...opt, [field]: value } : opt)),
    );
    if (field === "duration") {
      setDurationServerError(null);
    }
  };

  // Price is per month and a tenant pays it for every month of the duration.
  const calculateTotalPrice = (pricePerMonth: string, duration: number) => {
    const price = parseFloat(pricePerMonth);
    if (Number.isNaN(price)) return "--";
    return (price * Math.max(1, duration || 1)).toFixed(2);
  };

  const isFormValid =
    formData.name.trim().length >= 2 &&
    (formData.type !== "custom" || Boolean(formData.tenantId));

  const handleSubmit = async () => {
    try {
      setIsSaving(true);
      setSubmitError(null);

      if (formData.type === "custom" && !formData.tenantId) {
        throw new Error("Please select a tenant for a custom plan.");
      }

      const storageLimit = resolveStorageLimit(
        formData.storageUnlimited,
        formData.storageLimitGb,
      );
      if (!storageLimit.ok) {
        setStorageError(storageLimit.error);
        throw new Error(storageLimit.error);
      }
      setStorageError(null);

      if (duplicateDurations.size > 0) {
        setActiveTab("pricing");
        throw new Error(DUPLICATE_DURATION_MESSAGE);
      }

      const parsedDurationOptions = durationOptions
        .map((option) => ({
          durationMonths: Math.max(1, parseNumberOrDefault(String(option.duration), 1)),
          pricePerMonth: Math.max(0, parseNumberOrDefault(option.pricePerMonth, 0)),
        }))
        .filter((option) => option.durationMonths >= 1);

      const firstMonthlyPrice = parsedDurationOptions[0]?.pricePerMonth ?? 0;

      const payload = {
        name: formData.name.trim(),
        description: formData.description.trim(),
        type: formData.type,
        isActive: formData.isActive,
        assignedTenantId: formData.type === "custom" ? formData.tenantId : null,
        billingCycle: "monthly",
        basePrice: firstMonthlyPrice,
        usersLimit: Math.max(0, parseNumberOrDefault(formData.usersLimit, 0)),
        branchesLimit: Math.max(-1, parseNumberOrDefault(formData.branchesLimit, 1)),
        storageLimitGb: storageLimit.value,
        aiCreditsIncluded: Math.max(
          0,
          parseNumberOrDefault(formData.aiCreditsIncluded, 0),
        ),
        featureIds: selectedFeatureIds,
        popularFeatures: [],
        durationOptions: parsedDurationOptions,
      };

      if (isEditMode && planId) {
        const updated = await plansService.updatePlan(planId, {
          ...payload,
          applyToExistingSubscribers,
          removeFromExistingSubscribers,
        });
        if (removeFromExistingSubscribers) {
          const count = updated.featuresRemovedFromSubscribers ?? 0;
          toast.success(
            count > 0
              ? `Removed features from ${count} existing subscription${count === 1 ? "" : "s"}.`
              : "Saved. No existing subscriber had a feature this plan no longer offers.",
          );
        }
        if (applyToExistingSubscribers) {
          const count = updated.existingSubscribersUpdated ?? 0;
          toast.success(
            count > 0
              ? `New additions applied to ${count} existing subscription${count === 1 ? "" : "s"}.`
              : "Saved. Existing subscribers already had everything this plan now offers.",
          );
        }
      } else {
        await plansService.createPlan(payload);
      }

      router.push("/plans");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save plan";
      if (isDuplicateDurationError(message)) {
        // The server's duplicate-duration rejection belongs on the duration
        // fields, not only in the banner.
        setDurationServerError(message);
        setActiveTab("pricing");
      }
      if (/storage limit/i.test(message)) {
        setStorageError(message);
      }
      setSubmitError(message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title={isEditMode ? "Edit Plan" : "Create Plan"}
        breadcrumbs={[
          {
            label: "Plans",
            onClick: () => router.push("/plans"),
          },
          { label: isEditMode ? "Edit Plan" : "Create Plan" },
        ]}
        actions={[
          {
            label: "Reset",
            icon: RotateCcw,
            onClick: handleReset,
            variant: "outline",
            disabled: isLoading || isSaving,
          },
          {
            label: isSaving
              ? "Saving..."
              : isEditMode
                ? "Save Changes"
                : "Create Plan",
            icon: isSaving ? Loader2 : Check,
            onClick: () => void handleSubmit(),
            variant: "primary",
            disabled: isLoading || isSaving || !isFormValid,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        {submitError && (
          <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-950/30 dark:text-red-300">
            {submitError}
          </div>
        )}

        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black">
          <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4 lg:gap-8 px-4 md:px-6 py-4 md:py-6 items-start">
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">
                  Basic Information
                </h3>
                <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                  Configure plan details and limits.
                </p>
              </div>

              <div>
                <Label className="text-xs font-medium mb-2 block">Active Status</Label>
                <Switch
                  checked={formData.isActive}
                  onCheckedChange={(checked) =>
                    setFormData((prev) => ({ ...prev, isActive: checked }))
                  }
                />
              </div>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label className="text-xs font-medium mb-2 block">Plan Name</Label>
                  <Input
                    placeholder="e.g., Gold, Silver, Diamond"
                    value={formData.name}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, name: e.target.value }))
                    }
                  />
                </div>

                <div>
                  <Label className="text-xs font-medium mb-2 block">Plan Type</Label>
                  <Select
                    value={formData.type}
                    onValueChange={(value: "standard" | "custom") =>
                      setFormData((prev) => ({
                        ...prev,
                        type: value,
                        tenantId: value === "standard" ? "" : prev.tenantId,
                      }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select plan type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="standard">Standard</SelectItem>
                      <SelectItem value="custom">Custom (Enterprise)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <Label className="text-xs font-medium mb-2 block">Description</Label>
                <Textarea
                  placeholder="Brief description of the plan"
                  value={formData.description}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, description: e.target.value }))
                  }
                  rows={3}
                />
              </div>

              {formData.type === "custom" && (
                <div>
                  <Label className="text-xs font-medium mb-2 block">Assign to Tenant</Label>
                  <Select
                    value={formData.tenantId}
                    onValueChange={(value) =>
                      setFormData((prev) => ({ ...prev, tenantId: value }))
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select tenant" />
                    </SelectTrigger>
                    <SelectContent>
                      {tenantOptions.map((tenant) => (
                        <SelectItem key={tenant.id} value={tenant.id}>
                          {tenant.name} ({tenant.slug})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <Label className="text-xs font-medium mb-2 block">Users Limit</Label>
                  <Input
                    type="number"
                    min="0"
                    value={formData.usersLimit}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, usersLimit: e.target.value }))
                    }
                  />
                </div>

                <div>
                  <Label className="text-xs font-medium mb-2 block">Branches Limit</Label>
                  <Input
                    type="number"
                    min="-1"
                    value={formData.branchesLimit}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, branchesLimit: e.target.value }))
                    }
                    placeholder="-1 for Unlimited"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <Label className="text-xs font-medium block">Storage Limit (GB)</Label>
                    <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-zinc-400 cursor-pointer">
                      <Checkbox
                        aria-label="Unlimited storage"
                        checked={formData.storageUnlimited}
                        onCheckedChange={(checked) => {
                          setStorageError(null);
                          setFormData((prev) => ({
                            ...prev,
                            storageUnlimited: checked === true,
                          }));
                        }}
                      />
                      Unlimited storage
                    </label>
                  </div>
                  <Input
                    type="number"
                    min="1"
                    value={formData.storageUnlimited ? "" : formData.storageLimitGb}
                    disabled={formData.storageUnlimited}
                    aria-invalid={Boolean(storageError)}
                    onChange={(e) => {
                      setStorageError(null);
                      setFormData((prev) => ({ ...prev, storageLimitGb: e.target.value }));
                    }}
                    placeholder={formData.storageUnlimited ? "Unlimited" : "e.g., 10"}
                  />
                  {storageError && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      {storageError}
                    </p>
                  )}
                </div>

                <div>
                  <Label className="text-xs font-medium mb-2 block">AI Credits</Label>
                  <Input
                    type="number"
                    min="0"
                    value={formData.aiCreditsIncluded}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        aiCreditsIncluded: e.target.value,
                      }))
                    }
                  />
                </div>

              </div>

              {isEditMode && (
                // Tenants already on the plan keep what they bought; this only
                // passes on what the edit adds. Taking anything from them is
                // the separate box below.
                <label className="flex items-start gap-3 rounded-md border border-gray-200 dark:border-zinc-800 p-3 cursor-pointer">
                  <Checkbox
                    checked={applyToExistingSubscribers}
                    onCheckedChange={(checked) =>
                      setApplyToExistingSubscribers(checked === true)
                    }
                    className="mt-0.5"
                  />
                  <span className="text-sm">
                    <span className="font-medium block">
                      Apply new additions to existing subscribers
                    </span>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      Changes reach new subscribers only. Tick this to also give
                      tenants already on this plan any newly added features or
                      raised limits.
                    </span>
                  </span>
                </label>
              )}

              {isEditMode && (
                <label className="flex items-start gap-3 rounded-md border border-gray-200 dark:border-zinc-800 p-3 cursor-pointer">
                  <Checkbox
                    checked={removeFromExistingSubscribers}
                    onCheckedChange={(checked) =>
                      setRemoveFromExistingSubscribers(checked === true)
                    }
                    className="mt-0.5"
                  />
                  <span className="text-sm">
                    <span className="font-medium block">
                      Also remove unticked features from existing subscribers
                    </span>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      Tenants already on this plan immediately lose every
                      feature it no longer offers, even ones they paid for.
                      Their limits do not change.
                    </span>
                  </span>
                </label>
              )}
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-zinc-800" />

          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <TabsList className="w-full justify-start rounded-none bg-transparent p-0 h-auto overflow-x-auto">
              <TabsTrigger
                value="features"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 data-[state=active]:first:border-l-0 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none whitespace-nowrap"
              >
                Features
              </TabsTrigger>
              <TabsTrigger
                value="pricing"
                className="rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 border-b border-gray-200 dark:border-zinc-800 data-[state=active]:border-b-0 px-4 py-2.5 shadow-none -ml-[1px] whitespace-nowrap"
              >
                Duration & Pricing
              </TabsTrigger>
            </TabsList>

            <TabsContent value="features" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6 space-y-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="relative w-full lg:max-w-sm">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400 dark:text-zinc-500" />
                    <Input
                      value={featureSearch}
                      onChange={(event) => setFeatureSearch(event.target.value)}
                      placeholder="Search a module or feature…"
                      aria-label="Search features"
                      className="pl-9"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gray-600 dark:text-zinc-400">
                      <span className="font-medium text-gray-900 dark:text-white">
                        {selectedFeatureCount}
                      </span>{" "}
                      of {features.length} features selected
                    </span>
                    <span className="hidden h-4 w-px bg-gray-200 dark:bg-zinc-800 sm:block" />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={selectAllVisibleFeatures}
                    >
                      Select all
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={clearVisibleFeatures}
                    >
                      Clear
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={
                        expandedCategories.length > 0
                          ? collapseAllCategories
                          : expandAllCategories
                      }
                    >
                      {expandedCategories.length > 0
                        ? "Collapse all"
                        : "Expand all"}
                    </Button>
                  </div>
                </div>

                {visibleFeatureGroups.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-gray-200 dark:border-zinc-800 p-6 text-center text-sm text-gray-600 dark:text-zinc-400">
                    No module or feature matches “{featureSearch}”.
                  </p>
                ) : (
                  visibleFeatureGroups.map(({ category, features: items }) => {
                    const isExpanded =
                      expandedCategories.includes(category.slug) ||
                      normalizedFeatureSearch.length > 0;
                    const selectedInCategory = items.filter((item) =>
                      selectedFeatureIds.includes(item.id),
                    ).length;

                    return (
                      <div key={category.slug} className="space-y-2">
                        <div
                          className="flex items-start sm:items-center gap-2 sm:gap-3 p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 cursor-pointer hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
                          onClick={() => toggleCategoryExpanded(category.slug)}
                        >
                          <Checkbox
                            checked={
                              isCategoryFullySelected(items)
                                ? true
                                : isCategoryPartiallySelected(items)
                                  ? "indeterminate"
                                  : false
                            }
                            aria-label={`Select all ${category.label} features`}
                            className="flex-shrink-0"
                            onCheckedChange={() =>
                              toggleCategorySelection(items)
                            }
                            onClick={(e) => e.stopPropagation()}
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                              <span className="text-sm font-semibold text-gray-900 dark:text-white">
                                {category.label}
                              </span>
                              <span className="text-xs text-gray-500 dark:text-zinc-500">
                                {selectedInCategory} of {items.length} selected
                              </span>
                            </div>
                            {category.description ? (
                              <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                                {category.description}
                              </p>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            aria-label={`${isExpanded ? "Collapse" : "Expand"} ${category.label}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleCategoryExpanded(category.slug);
                            }}
                            className="flex-shrink-0 p-1 hover:bg-gray-200 dark:hover:bg-zinc-700 rounded"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-gray-600 dark:text-zinc-400" />
                            )}
                          </button>
                        </div>
                        {isExpanded && (
                          <div className="ml-4 sm:ml-6 pl-3 sm:pl-4 border-l-2 border-gray-200 dark:border-zinc-800 space-y-2">
                            {items.map((feature) => (
                              <div
                                key={feature.id}
                                className="flex items-start gap-2 sm:gap-3 p-2 rounded hover:bg-gray-50 dark:hover:bg-zinc-900 cursor-pointer"
                                onClick={() => toggleFeature(feature.id)}
                              >
                                <Checkbox
                                  checked={selectedFeatureIds.includes(
                                    feature.id,
                                  )}
                                  onCheckedChange={() =>
                                    toggleFeature(feature.id)
                                  }
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex-shrink-0"
                                />
                                <div className="flex-1 min-w-0 pt-0.5">
                                  <span className="text-sm text-gray-900 dark:text-white">
                                    {feature.title}
                                  </span>
                                  <p className="text-xs text-gray-600 dark:text-zinc-400 mt-0.5">
                                    {feature.description || "No description"}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </TabsContent>

            <TabsContent value="pricing" className="mt-0 p-0">
              <div className="px-4 md:px-6 py-4 md:py-6">
                {durationServerError && duplicateDurations.size === 0 && (
                  <p className="mb-3 text-xs text-red-600 dark:text-red-400">
                    {durationServerError}
                  </p>
                )}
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
                        {durationOptions.length > 1 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => removeDurationOption(option.id)}
                            className="h-6 w-6 p-0 hover:bg-red-100 dark:hover:bg-red-900/20"
                          >
                            <X className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />
                          </Button>
                        )}
                      </div>

                      <div className="space-y-3">
                        <div>
                          <Label className="text-xs font-medium mb-1.5 block">
                            Duration (months)
                          </Label>
                          <Input
                            type="number"
                            min="1"
                            value={option.duration}
                            aria-invalid={duplicateDurations.has(option.duration)}
                            onChange={(e) =>
                              updateDurationOption(
                                option.id,
                                "duration",
                                parseInt(e.target.value, 10) || 1,
                              )
                            }
                          />
                          {duplicateDurations.has(option.duration) && (
                            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                              {DUPLICATE_DURATION_MESSAGE}
                            </p>
                          )}
                        </div>

                        <div>
                          <Label className="text-xs font-medium mb-1.5 block">
                            Price
                          </Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={option.pricePerMonth}
                            onChange={(e) =>
                              updateDurationOption(
                                option.id,
                                "pricePerMonth",
                                e.target.value,
                              )
                            }
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-3 mt-3 border-t border-gray-200 dark:border-zinc-800">
                        <span className="text-xs text-gray-600 dark:text-zinc-400">
                          Total upfront
                        </span>
                        <span className="text-sm font-semibold text-gray-900 dark:text-white">
                          {currencySymbol}
                          {calculateTotalPrice(option.pricePerMonth, option.duration)}
                        </span>
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={addDurationOption}
                    className="p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border-2 border-dashed border-gray-300 dark:border-zinc-700 hover:border-[var(--brand-primary)] hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors flex flex-col items-center justify-center gap-2 min-h-[200px]"
                  >
                    <div className="w-10 h-10 rounded-full bg-[var(--brand-primary)]/10 flex items-center justify-center">
                      <Plus className="w-5 h-5 text-[var(--brand-primary)]" />
                    </div>
                    <span className="text-sm font-medium text-[var(--brand-primary)]">
                      Add Custom Duration
                    </span>
                  </button>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </>
  );
}
