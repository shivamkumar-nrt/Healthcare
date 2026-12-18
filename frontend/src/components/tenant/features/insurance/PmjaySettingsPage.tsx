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
  type PmjayIntegrationSetting,
} from "@/services/insurance-masters.service";
import { branchesService, type BranchItem } from "@/services/branches.service";

const MANAGE_PERMISSION = "tenant:insurance.pmjay-setting:update";

const httpsUrl = (label: string) =>
  z
    .string()
    .trim()
    .max(500)
    .refine(
      (value) => value === "" || /^https:\/\/[^\s]+$/.test(value),
      `${label} must be a valid https:// URL`,
    );

function buildSchema(hasStoredSecret: boolean) {
  return z
    .object({
      mode: z.enum(["SIMULATION", "LIVE"]),
      hospitalEmpanelmentId: z.string().trim().max(100),
      bisBaseUrl: httpsUrl("BIS base URL"),
      tokenUrl: httpsUrl("Token URL"),
      clientId: z.string().trim().max(200),
      clientSecret: z.string().max(500),
    })
    .superRefine((values, ctx) => {
      if (values.mode !== "LIVE") return;
      const required = (field: "bisBaseUrl" | "tokenUrl" | "clientId", msg: string) => {
        if (!values[field]) ctx.addIssue({ code: "custom", path: [field], message: msg });
      };
      required("bisBaseUrl", "BIS base URL is required for LIVE mode");
      required("tokenUrl", "Token URL is required for LIVE mode");
      required("clientId", "Client ID is required for LIVE mode");
      if (!values.clientSecret && !hasStoredSecret) {
        ctx.addIssue({
          code: "custom",
          path: ["clientSecret"],
          message: "Client secret is required for LIVE mode",
        });
      }
    });
}

type FormValues = {
  mode: "SIMULATION" | "LIVE";
  hospitalEmpanelmentId: string;
  bisBaseUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
};

const emptyValues: FormValues = {
  mode: "SIMULATION",
  hospitalEmpanelmentId: "",
  bisBaseUrl: "",
  tokenUrl: "",
  clientId: "",
  clientSecret: "",
};

function toFormValues(setting: PmjayIntegrationSetting): FormValues {
  return {
    mode: setting.mode,
    hospitalEmpanelmentId: setting.hospitalEmpanelmentId ?? "",
    bisBaseUrl: setting.bisBaseUrl ?? "",
    tokenUrl: setting.tokenUrl ?? "",
    clientId: setting.clientId ?? "",
    clientSecret: "",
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
      "Demo data only. Nothing is sent to NHA, so it is safe for training and testing.",
    icon: FlaskConical,
    selected:
      "border-amber-400 bg-amber-50 ring-1 ring-amber-300 dark:border-amber-700 dark:bg-amber-950/30 dark:ring-amber-800",
    iconTone: "text-amber-600 dark:text-amber-400",
  },
  {
    value: "LIVE" as const,
    title: "Live",
    description:
      "Real NHA calls using this hospital's own credentials and real patient data.",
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

export function PmjaySettingsPage() {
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
  const [setting, setSetting] = useState<PmjayIntegrationSetting | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [pendingLive, setPendingLive] = useState<FormValues | null>(null);

  const hasStoredSecret = setting?.hasClientSecret ?? false;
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
        const result = await insuranceMastersService.getPmjayIntegrationSetting(id);
        setSetting(result);
        reset(toFormValues(result));
        setShowSecret(false);
      } catch (error) {
        setSetting(null);
        toast.error(
          error instanceof Error ? error.message : "Failed to load PM-JAY settings",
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
    const loadingToast = toast.loading("Saving PM-JAY settings...");
    try {
      setSaving(true);
      const saved = await insuranceMastersService.savePmjayIntegrationSetting({
        branchId,
        mode: values.mode,
        hospitalEmpanelmentId: values.hospitalEmpanelmentId.trim(),
        bisBaseUrl: values.bisBaseUrl.trim(),
        tokenUrl: values.tokenUrl.trim(),
        clientId: values.clientId.trim(),
        clientSecret: values.clientSecret || undefined,
        isActive: true,
      });
      setSetting(saved);
      reset(toFormValues(saved));
      setShowSecret(false);
      toast.success("PM-JAY settings saved", { id: loadingToast });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save PM-JAY settings",
        { id: loadingToast },
      );
    } finally {
      setSaving(false);
    }
  };

  // Going from Simulation to Live starts real calls with real patient data, so
  // it needs an explicit confirmation rather than a silent save.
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
      const result = await insuranceMastersService.testPmjayConnection(branchId);
      setSetting(result);
      if (result.lastTestStatus === "SUCCESS") {
        toast.success("Connection test succeeded");
      } else {
        toast.error(result.lastTestMessage || "Connection test failed");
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
    empanelment: Boolean(setting?.hospitalEmpanelmentId),
    urls: Boolean(setting?.bisBaseUrl && setting?.tokenUrl),
    credentials: Boolean(setting?.clientId && setting?.hasClientSecret),
    tested: testPassed,
  };
  const readyCount = Object.values(readiness).filter(Boolean).length;

  return (
    <>
      <PageHeader
        title="PM-JAY Settings"
        breadcrumbs={[
          { label: "Insurance & TPA" },
          { label: "PM-JAY Settings" },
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
                Each branch has its own PM-JAY mode and credentials.
              </FieldHint>
            </div>

            {setting && (
              <div className="flex flex-wrap items-center gap-2">
                <ModeBadge mode={setting.mode} />
                <Badge
                  variant="outline"
                  className={
                    setting.hasClientSecret
                      ? "border-green-300 text-green-700 dark:border-green-800 dark:text-green-300"
                      : "text-gray-500 dark:text-zinc-400"
                  }
                >
                  <KeyRound className="mr-1 h-3 w-3" />
                  {setting.hasClientSecret ? "Secret stored" : "No secret stored"}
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

                {/* Mode */}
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
                              className={`rounded-lg border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-70 ${
                                active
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
                      Live mode needs all credentials below. Aadhaar e-KYC stays
                      unavailable until a real e-KYC gateway is configured.
                    </p>
                  )}
                </Card>

                {/* Credentials */}
                <Card className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        NHA credentials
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
                    <div className="sm:col-span-2">
                      <Label className="text-sm">Hospital empanelment ID</Label>
                      <Input
                        className="mt-1"
                        placeholder="e.g. HEM-KA-123456"
                        disabled={readOnly}
                        {...register("hospitalEmpanelmentId")}
                      />
                      <FieldHint>Issued to the hospital by the State Health Agency / NHA.</FieldHint>
                      <FieldError message={errors.hospitalEmpanelmentId?.message} />
                    </div>

                    <div>
                      <Label className="text-sm">
                        BIS base URL{mode === "LIVE" ? " *" : ""}
                      </Label>
                      <Input
                        className="mt-1"
                        placeholder="https://"
                        disabled={readOnly}
                        {...register("bisBaseUrl")}
                      />
                      <FieldError message={errors.bisBaseUrl?.message} />
                    </div>

                    <div>
                      <Label className="text-sm">
                        Token URL{mode === "LIVE" ? " *" : ""}
                      </Label>
                      <Input
                        className="mt-1"
                        placeholder="https://"
                        disabled={readOnly}
                        {...register("tokenUrl")}
                      />
                      <FieldError message={errors.tokenUrl?.message} />
                    </div>

                    <div>
                      <Label className="text-sm">
                        Client ID{mode === "LIVE" ? " *" : ""}
                      </Label>
                      <Input
                        className="mt-1"
                        autoComplete="off"
                        disabled={readOnly}
                        {...register("clientId")}
                      />
                      <FieldError message={errors.clientId?.message} />
                    </div>

                    <div>
                      <Label className="text-sm">
                        Client secret
                        {mode === "LIVE" && !hasStoredSecret ? " *" : ""}
                      </Label>
                      <div className="relative mt-1">
                        <Input
                          type={showSecret ? "text" : "password"}
                          autoComplete="new-password"
                          className="pr-10"
                          disabled={readOnly}
                          placeholder={
                            hasStoredSecret ? "•••••••• (stored)" : "Enter client secret"
                          }
                          {...register("clientSecret")}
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
                          : "Stored encrypted. It is never shown again after saving."}
                      </FieldHint>
                      <FieldError message={errors.clientSecret?.message} />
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
                      done={readiness.empanelment}
                      label="Empanelment ID saved"
                    />
                    <ReadinessItem
                      done={readiness.urls}
                      label="BIS and token URLs saved"
                    />
                    <ReadinessItem
                      done={readiness.credentials}
                      label="Client ID and secret saved"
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

                <Card className="p-4">
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    Connection test
                  </p>
                  <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                    Checks that the saved credentials can get an access token from
                    NHA. It does not look up any patient.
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
                      className={`mt-3 rounded-md border p-3 text-xs ${
                        testPassed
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
              </div>
            </div>
          </form>
        )}
      </div>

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
              From now on, PM-JAY beneficiary searches and verifications for this
              branch will go to NHA using this hospital&apos;s credentials, with
              real patient data. Make sure the credentials are correct, then run
              a connection test after saving.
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
