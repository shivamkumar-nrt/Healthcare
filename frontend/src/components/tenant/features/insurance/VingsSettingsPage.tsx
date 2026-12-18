"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Loader2,
  Plug,
  RotateCcw,
  Save,
  ShieldCheck,
  XCircle,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  insuranceMastersService,
  type VingsIntegrationSetting,
} from "@/services/insurance-masters.service";
import { branchesService, type BranchItem } from "@/services/branches.service";

const MANAGE_PERMISSION = "tenant:insurance.vings-setting:update";

const httpsUrl = (label: string) =>
  z
    .string()
    .trim()
    .max(500)
    .refine(
      (value) => value === "" || /^https?:\/\/[^\s]+$/.test(value),
      `${label} must be a valid URL`,
    );

function buildSchema(hasStoredSecret: boolean) {
  return z
    .object({
      mode: z.enum(["SIMULATION", "LIVE"]),
      hospitalRohiniCode: z.string().trim().max(100),
      vidalProviderId: z.string().trim().max(100),
      vingsBaseUrl: httpsUrl("VINGS Gateway base URL"),
      apiKey: z.string().trim().max(200),
      apiSecret: z.string().max(500),
    })
    .superRefine((values, ctx) => {
      if (values.mode !== "LIVE") return;
      const required = (
        field: "hospitalRohiniCode" | "vingsBaseUrl" | "apiKey",
        msg: string,
      ) => {
        if (!values[field]) {
          ctx.addIssue({ code: "custom", path: [field], message: msg });
        }
      };
      required("hospitalRohiniCode", "Hospital ROHINI code is required for LIVE mode");
      required("vingsBaseUrl", "VINGS gateway base URL is required for LIVE mode");
      required("apiKey", "API key is required for LIVE mode");
      if (!values.apiSecret && !hasStoredSecret) {
        ctx.addIssue({
          code: "custom",
          path: ["apiSecret"],
          message: "API secret is required for LIVE mode",
        });
      }
    });
}

type FormValues = {
  mode: "SIMULATION" | "LIVE";
  hospitalRohiniCode: string;
  vidalProviderId: string;
  vingsBaseUrl: string;
  apiKey: string;
  apiSecret: string;
};

const emptyValues: FormValues = {
  mode: "SIMULATION",
  hospitalRohiniCode: "",
  vidalProviderId: "",
  vingsBaseUrl: "",
  apiKey: "",
  apiSecret: "",
};

function toFormValues(setting: VingsIntegrationSetting): FormValues {
  return {
    mode: setting.mode,
    hospitalRohiniCode: setting.hospitalRohiniCode ?? "",
    vidalProviderId: setting.vidalProviderId ?? "",
    vingsBaseUrl: setting.vingsBaseUrl ?? "",
    apiKey: setting.apiKey ?? "",
    apiSecret: "",
  };
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-xs text-red-500">{message}</p>;
}

function FieldHint({ children }: { children: React.ReactNode }) {
  return <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">{children}</p>;
}

const MODE_OPTIONS = [
  {
    value: "SIMULATION" as const,
    title: "Simulation",
    description:
      "Demo data only. Instant testing with deterministic Vidal Health & TPA mock responses without live credentials.",
    icon: FlaskConical,
    selected:
      "border-amber-400 bg-amber-50 ring-1 ring-amber-300 dark:border-amber-700 dark:bg-amber-950/30 dark:ring-amber-800",
    iconTone: "text-amber-600 dark:text-amber-400",
  },
  {
    value: "LIVE" as const,
    title: "Live",
    description:
      "Real VINGS gateway calls using this hospital's ROHINI Code, Vidal Provider ID, and real credentials.",
    icon: Zap,
    selected:
      "border-green-500 bg-green-50 ring-1 ring-green-300 dark:border-green-700 dark:bg-green-950/30 dark:ring-green-800",
    iconTone: "text-green-600 dark:text-green-400",
  },
];

function ModeBadge({ mode }: { mode: "SIMULATION" | "LIVE" }) {
  return mode === "LIVE" ? (
    <Badge className="bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-950/40 dark:text-green-300">
      <Zap className="mr-1 h-3 w-3" /> Live
    </Badge>
  ) : (
    <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-300">
      <FlaskConical className="mr-1 h-3 w-3" /> Simulation
    </Badge>
  );
}

function ReadinessItem({
  done,
  label,
  detail,
}: {
  done: boolean;
  label: string;
  detail?: string;
}) {
  return (
    <li className="flex items-start gap-2">
      {done ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600 dark:text-green-400" />
      ) : (
        <Circle className="mt-0.5 h-4 w-4 shrink-0 text-gray-300 dark:text-zinc-600" />
      )}
      <div className="min-w-0">
        <p
          className={`text-sm ${done ? "text-gray-900 dark:text-white" : "text-gray-500 dark:text-zinc-400"}`}
        >
          {label}
        </p>
        {detail && <p className="text-xs text-gray-500 dark:text-zinc-500">{detail}</p>}
      </div>
    </li>
  );
}

export function VingsSettingsPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canManage =
    !permissionsLoading && hasPermissionSlug(permissionSlugs, MANAGE_PERMISSION);

  const [branches, setBranches] = useState<BranchItem[]>([]);
  const clinicBranches = useMemo(
    () =>
      branches.filter(
        (branch) =>
          branch.isActive &&
          (branch.type === "clinic" || branch.type === "branch"),
      ),
    [branches],
  );
  const [branchId, setBranchId] = useState("");
  const [setting, setSetting] = useState<VingsIntegrationSetting | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [pendingLive, setPendingLive] = useState<FormValues | null>(null);

  const hasStoredSecret = setting?.hasApiSecret ?? false;
  const schema = useMemo(() => buildSchema(hasStoredSecret), [hasStoredSecret]);

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isDirty },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: emptyValues,
  });
  const mode = watch("mode");

  useEffect(() => {
    void branchesService
      .listBranches({}, { page: 1, pageSize: 500 })
      .then((response) => setBranches(response.data))
      .catch(() => toast.error("Failed to load branches"));
  }, []);

  useEffect(() => {
    if (branchId || clinicBranches.length === 0) return;
    const match = activeBranch?.id
      ? clinicBranches.find((branch) => branch.id === activeBranch.id)
      : undefined;
    setBranchId((match ?? clinicBranches[0]).id);
  }, [activeBranch?.id, branchId, clinicBranches]);

  const loadSetting = useCallback(
    async (id: string) => {
      try {
        setLoading(true);
        const result = await insuranceMastersService.getVingsIntegrationSetting(id);
        setSetting(result);
        reset(toFormValues(result));
        setShowSecret(false);
      } catch (error) {
        setSetting(null);
        toast.error(
          error instanceof Error ? error.message : "Failed to load VINGS settings",
        );
      } finally {
        setLoading(false);
      }
    },
    [reset],
  );

  useEffect(() => {
    if (branchId) void loadSetting(branchId);
  }, [branchId, loadSetting]);

  const persist = async (values: FormValues) => {
    if (!canManage || !branchId) return;
    const loadingToast = toast.loading("Saving VINGS settings...");
    try {
      setSaving(true);
      const saved = await insuranceMastersService.saveVingsIntegrationSetting({
        branchId,
        mode: values.mode,
        hospitalRohiniCode: values.hospitalRohiniCode.trim(),
        vidalProviderId: values.vidalProviderId.trim(),
        vingsBaseUrl: values.vingsBaseUrl.trim(),
        apiKey: values.apiKey.trim(),
        apiSecret: values.apiSecret || undefined,
        isActive: true,
      });
      setSetting(saved);
      reset(toFormValues(saved));
      setShowSecret(false);
      toast.success("VINGS settings saved", { id: loadingToast });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save VINGS settings",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (values: FormValues) => {
    if (values.mode === "LIVE" && setting?.mode !== "LIVE") {
      setPendingLive(values);
      return;
    }
    await persist(values);
  };

  const handleTest = async () => {
    if (!canManage || !branchId) return;
    try {
      setTesting(true);
      const res = await insuranceMastersService.testVingsConnection(branchId);
      await loadSetting(branchId);
      if (res.success || res.status === "SUCCESS") {
        toast.success(res.message || "Gateway connection test succeeded");
      } else {
        toast.error(res.message || "Gateway connection test failed");
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Connection test failed");
    } finally {
      setTesting(false);
    }
  };

  const readOnly = !canManage;
  const savedLive = setting?.mode === "LIVE";
  const canTest = canManage && Boolean(setting?.id) && savedLive && !isDirty;
  const testPassed = setting?.lastTestStatus === "SUCCESS";
  const branchName =
    clinicBranches.find((branch) => branch.id === branchId)?.name ?? "this branch";

  const readiness = {
    rohini: Boolean(setting?.hospitalRohiniCode),
    url: Boolean(setting?.vingsBaseUrl),
    credentials: Boolean(setting?.apiKey && setting?.hasApiSecret),
    tested: testPassed,
  };
  const readyCount = Object.values(readiness).filter(Boolean).length;

  return (
    <>
      <PageHeader
        title="Vidal VINGS Settings"
        breadcrumbs={[
          { label: "Insurance & TPA" },
          { label: "Vidal VINGS Settings" },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* Status strip */}
        <Card className="p-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="w-full max-w-xs">
              <Label className="flex items-center gap-1.5 text-sm">
                <Building2 className="h-3.5 w-3.5" /> Branch
              </Label>
              <Select
                value={branchId}
                onValueChange={(value) => {
                  if (value !== branchId) setBranchId(value);
                }}
              >
                <SelectTrigger className="mt-1">
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {clinicBranches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldHint>
                Each branch has its own VINGS mode and credentials.
              </FieldHint>
            </div>

            {setting && (
              <div className="flex flex-wrap items-center gap-2">
                <ModeBadge mode={setting.mode} />
                <Badge
                  variant="outline"
                  className={
                    setting.hasApiSecret
                      ? "border-green-300 text-green-700 dark:border-green-800 dark:text-green-300"
                      : "text-gray-500 dark:text-zinc-400"
                  }
                >
                  <KeyRound className="mr-1 h-3 w-3" />
                  {setting.hasApiSecret ? "Secret stored" : "No secret stored"}
                </Badge>
                {setting.lastTestedAt && (
                  <Badge
                    variant="outline"
                    className={
                      testPassed
                        ? "border-green-300 text-green-700 dark:border-green-800 dark:text-green-300"
                        : "border-red-300 text-red-700 dark:border-red-800 dark:text-red-300"
                    }
                  >
                    {testPassed ? (
                      <CheckCircle2 className="mr-1 h-3 w-3" />
                    ) : (
                      <XCircle className="mr-1 h-3 w-3" />
                    )}
                    Test {testPassed ? "passed" : "failed"}
                  </Badge>
                )}
              </div>
            )}
          </div>
        </Card>

        {loading ? (
          <Card className="p-6">
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading settings...
            </div>
          </Card>
        ) : !setting ? (
          <Card className="p-6">
            <p className="text-sm text-gray-500">Select a branch to view its settings.</p>
          </Card>
        ) : (
          <form onSubmit={handleSubmit(handleSave)} noValidate>
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="space-y-4 lg:col-span-2">
                {readOnly && (
                  <Card className="border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
                    You have view-only access. Settings cannot be changed.
                  </Card>
                )}

                {/* Integration Mode Card */}
                <Card className="p-4">
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Integration mode
                  </p>
                  <Controller
                    name="mode"
                    control={control}
                    render={({ field }) => (
                      <div
                        role="radiogroup"
                        aria-label="Integration mode"
                        className="mt-3 grid gap-3 sm:grid-cols-2"
                      >
                        {MODE_OPTIONS.map((option) => {
                          const active = field.value === option.value;
                          const Icon = option.icon;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              disabled={readOnly}
                              onClick={() => field.onChange(option.value)}
                              className={`rounded-lg border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-70 ${active
                                ? option.selected
                                : "border-gray-200 hover:border-gray-300 dark:border-zinc-800 dark:hover:border-zinc-700"
                                }`}
                            >
                              <div className="flex items-center gap-2">
                                <Icon className={`h-4 w-4 ${option.iconTone}`} />
                                <span
                                  className="text-sm text-gray-900 dark:text-white"
                                  style={{ fontWeight: 600 }}
                                >
                                  {option.title}
                                </span>
                                {active && (
                                  <CheckCircle2 className="ml-auto h-4 w-4 text-gray-700 dark:text-zinc-300" />
                                )}
                              </div>
                              <p className="mt-1 text-xs text-gray-600 dark:text-zinc-400">
                                {option.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  />
                  {mode === "LIVE" && (
                    <p className="mt-3 flex items-start gap-2 text-xs text-amber-700 dark:text-amber-400">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      Live mode requires valid Vidal Health credentials and active ROHINI empanelment.
                    </p>
                  )}
                </Card>

                {/* Vidal Health Credentials Card */}
                <Card className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        Vidal Health credentials
                      </p>
                      <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
                        {mode === "LIVE"
                          ? "Required for Live mode."
                          : "Not used while in Simulation. You can fill them in ahead of going Live."}
                      </p>
                    </div>
                    <ShieldCheck className="h-5 w-5 shrink-0 text-gray-400" />
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label className="text-sm">
                        Hospital ROHINI code{mode === "LIVE" ? " *" : ""}
                      </Label>
                      <Input
                        className="mt-1"
                        placeholder="e.g. 8900451234567"
                        disabled={readOnly}
                        {...register("hospitalRohiniCode")}
                      />
                      <FieldHint>Registry of Hospitals in Network of Insurance code.</FieldHint>
                      <FieldError message={errors.hospitalRohiniCode?.message} />
                    </div>

                    <div>
                      <Label className="text-sm">Vidal Provider / Center ID</Label>
                      <Input
                        className="mt-1"
                        placeholder="e.g. VIDAL-PRV-9821"
                        disabled={readOnly}
                        {...register("vidalProviderId")}
                      />
                      <FieldHint>Assigned hospital identifier from Vidal Health TPA.</FieldHint>
                      <FieldError message={errors.vidalProviderId?.message} />
                    </div>

                    <div className="sm:col-span-2">
                      <Label className="text-sm">
                        VINGS gateway base URL{mode === "LIVE" ? " *" : ""}
                      </Label>
                      <Input
                        className="mt-1"
                        placeholder="https://vings-gateway.vidalhealth.com/api/v1"
                        disabled={readOnly}
                        {...register("vingsBaseUrl")}
                      />
                      <FieldHint>
                        Base gateway URL for VINGS API. Defaults to mock simulator when blank.
                      </FieldHint>
                      <FieldError message={errors.vingsBaseUrl?.message} />
                    </div>

                    <div>
                      <Label className="text-sm">
                        VINGS API key{mode === "LIVE" ? " *" : ""}
                      </Label>
                      <Input
                        className="mt-1"
                        autoComplete="off"
                        disabled={readOnly}
                        placeholder="Live API Client Key"
                        {...register("apiKey")}
                      />
                      <FieldError message={errors.apiKey?.message} />
                    </div>

                    <div>
                      <Label className="text-sm">
                        VINGS API secret
                        {mode === "LIVE" && !hasStoredSecret ? " *" : ""}
                      </Label>
                      <div className="relative mt-1">
                        <Input
                          type={showSecret ? "text" : "password"}
                          autoComplete="new-password"
                          className="pr-10"
                          disabled={readOnly}
                          placeholder={
                            hasStoredSecret ? "•••••••• (stored)" : "Enter VINGS API secret"
                          }
                          {...register("apiSecret")}
                        />
                        <button
                          type="button"
                          onClick={() => setShowSecret((value) => !value)}
                          className="absolute inset-y-0 right-2 flex items-center text-gray-400 hover:text-gray-600 dark:hover:text-zinc-300"
                          aria-label={showSecret ? "Hide secret" : "Show secret"}
                          tabIndex={-1}
                        >
                          {showSecret ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                      <FieldHint>
                        {hasStoredSecret
                          ? "A secret is stored. Leave blank to keep it, or type a new one to replace it. It is never shown again."
                          : "Stored encrypted with AES-256-GCM. It is never shown again after saving."}
                      </FieldHint>
                      <FieldError message={errors.apiSecret?.message} />
                    </div>
                  </div>

                  {canManage && (
                    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-4 dark:border-zinc-800">
                      <Button type="submit" disabled={saving || !isDirty}>
                        {saving ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="mr-2 h-4 w-4" />
                        )}
                        Save settings
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!isDirty || saving}
                        onClick={() => {
                          if (setting) reset(toFormValues(setting));
                          setShowSecret(false);
                        }}
                      >
                        <RotateCcw className="mr-2 h-4 w-4" />
                        Discard
                      </Button>
                      {isDirty && (
                        <span className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                          Unsaved changes
                        </span>
                      )}
                    </div>
                  )}
                </Card>
              </div>

              {/* Right rail */}
              <div className="space-y-4">
                {/* Live readiness */}
                <Card className="p-4">
                  <div className="flex items-center justify-between">
                    <p
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      Live readiness
                    </p>
                    <span className="text-xs text-gray-500 dark:text-zinc-400">
                      {readyCount}/4
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-green-500 transition-all"
                      style={{ width: `${(readyCount / 4) * 100}%` }}
                    />
                  </div>
                  <ul className="mt-4 space-y-3">
                    <ReadinessItem
                      done={readiness.rohini}
                      label="Hospital ROHINI code saved"
                    />
                    <ReadinessItem
                      done={readiness.url}
                      label="VINGS gateway URL configured"
                    />
                    <ReadinessItem
                      done={readiness.credentials}
                      label="API key and secret saved"
                    />
                    <ReadinessItem
                      done={readiness.tested}
                      label="Connection test passed"
                      detail={
                        !savedLive
                          ? "Save the branch in Live mode to test."
                          : undefined
                      }
                    />
                  </ul>
                  <p className="mt-3 text-xs text-gray-500 dark:text-zinc-500">
                    Shows what is saved for {branchName}, not unsaved edits.
                  </p>
                </Card>

                {/* Connection test */}
                <Card className="p-4">
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Connection test
                  </p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    Checks that the saved credentials can connect to Vidal Health
                    VINGS Gateway. It does not submit any claim.
                  </p>

                  {canManage && (
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-3 w-full"
                      onClick={() => void handleTest()}
                      disabled={!canTest || testing || saving}
                    >
                      {testing ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <Plug className="mr-2 h-4 w-4" />
                      )}
                      Test connection
                    </Button>
                  )}
                  {canManage && !canTest && (
                    <p className="mt-2 text-xs text-gray-500 dark:text-zinc-500">
                      {isDirty
                        ? "Save your changes first."
                        : "Available once the branch is saved in Live mode."}
                    </p>
                  )}

                  {setting.lastTestedAt && (
                    <div
                      className={`mt-3 rounded-md border p-3 text-xs ${testPassed
                        ? "border-green-300 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950/30 dark:text-green-300"
                        : "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
                        }`}
                    >
                      <div
                        className="flex items-center gap-1.5"
                        style={{ fontWeight: 600 }}
                      >
                        {testPassed ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        {testPassed ? "Success" : "Failed"}
                      </div>
                      <p className="mt-1">
                        {new Date(setting.lastTestedAt).toLocaleString()}
                      </p>
                      {setting.lastTestMessage && (
                        <p className="mt-0.5 break-words">{setting.lastTestMessage}</p>
                      )}
                    </div>
                  )}
                </Card>

                {/* Universal Insurance Compatibility info card */}
                <Card className="p-4 bg-slate-50 dark:bg-zinc-900/50">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <p
                        className="text-xs text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        Universal Insurance Compatibility
                      </p>
                      <p className="mt-1 text-xs text-gray-600 dark:text-zinc-400">
                        When a claim has Vidal Health or any partner TPA configured,
                        Klinivate EMR routes requests through this VINGS adapter
                        automatically. Other TPAs continue using standard digital workflows.
                      </p>
                    </div>
                  </div>
                </Card>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Confirmation Dialog before switching to LIVE */}
      <Dialog
        open={pendingLive !== null}
        onOpenChange={(open) => {
          if (!open) setPendingLive(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950/40">
                <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              </div>
              <DialogTitle>Switch {branchName} to Live?</DialogTitle>
            </div>
            <DialogDescription className="pt-2">
              From now on, pre-authorizations and cashless claims for this branch
              will go to Vidal Health VINGS Gateway using this hospital&apos;s
              credentials, with real patient data. Make sure the credentials are
              correct, then run a connection test after saving.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setPendingLive(null)}>
              Cancel
            </Button>
            <Button
              disabled={saving}
              onClick={async () => {
                const values = pendingLive;
                setPendingLive(null);
                if (values) await persist(values);
              }}
            >
              Switch to Live and save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
