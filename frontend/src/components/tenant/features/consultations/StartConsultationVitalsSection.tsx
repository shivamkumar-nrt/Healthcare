"use client";

import { useMemo, useRef, useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import {
  Activity,
  AlertTriangle,
  Brain,
  CornerDownLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Droplets,
  Heart,
  Info,
  Keyboard,
  Lightbulb,
  RefreshCw,
  RotateCcw,
  Ruler,
  ShieldAlert,
  Siren,
  Sparkles,
  Thermometer,
  User,
  Weight,
  Wind,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ConsultationVitalsRecord } from "./consultation-records";
import {
  adultReferenceRanges,
  calculateBmi,
  calculateNEWS2,
  getClinicalAlerts,
  getNews2Param,
  parseQuickVitalsInput,
  quickVitalsInputPresets,
  getSmartVitalsMeasurements,
  getVitalStatus,
  getVitalsValidationIssuesFromFormValues,
  quickVitalsTemplates,
  toSmartVitalsFormValues,
  vitalStatusStyles,
  type ClinicalAlert,
  type ConsultationVitalsTemplate,
  type SmartVitalsFormValues,
  type VitalStatus,
} from "./consultation-vitals.helpers";

const painColors = [
  "bg-green-500",
  "bg-green-400",
  "bg-lime-400",
  "bg-yellow-400",
  "bg-amber-400",
  "bg-amber-500",
  "bg-orange-500",
  "bg-red-400",
  "bg-red-500",
  "bg-red-600",
  "bg-red-700",
];

function TemplateIcon({
  icon,
  className,
}: {
  icon: ConsultationVitalsTemplate["icon"];
  className?: string;
}) {
  switch (icon) {
    case "check-circle":
      return <CheckCircle2 className={className} />;
    case "activity":
      return <Activity className={className} />;
    case "clipboard-list":
      return <ClipboardList className={className} />;
    case "heart":
      return <Heart className={className} />;
    case "thermometer":
      return <Thermometer className={className} />;
    case "sparkles":
      return <Sparkles className={className} />;
    default:
      return <Activity className={className} />;
  }
}

function ClinicalAlertIcon({
  icon,
  className,
}: {
  icon: ClinicalAlert["icon"];
  className?: string;
}) {
  switch (icon) {
    case "siren":
      return <Siren className={className} />;
    case "shield-alert":
      return <ShieldAlert className={className} />;
    case "lightbulb":
      return <Lightbulb className={className} />;
    case "info":
      return <Info className={className} />;
    case "alert-triangle":
    default:
      return <AlertTriangle className={className} />;
  }
}

function VitalsInputCard({
  label,
  icon: Icon,
  status,
  children,
}: {
  label: string;
  icon: typeof Activity;
  status: VitalStatus;
  children: React.ReactNode;
}) {
  const styles = vitalStatusStyles[status];

  return (
    <div
      className={`rounded-lg border p-3 sm:p-4 transition-colors ${styles.border} ${
        status !== "none" ? styles.bg : "bg-white dark:bg-black"
      }`}
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Icon className={`h-4 w-4 ${styles.text}`} />
          <Label className={`text-xs ${styles.text}`}>{label}</Label>
        </div>
        {status !== "none" && (
          <div className="flex items-center gap-1">
            <span className={`h-1.5 w-1.5 rounded-full ${styles.dot}`} />
            <span className={`text-[0.5625rem] ${styles.text}`} style={{ fontWeight: 600 }}>
              {status === "normal"
                ? "Normal"
                : status === "warning"
                  ? "Elevated"
                  : "Critical"}
            </span>
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

interface StartConsultationVitalsSectionProps {
  form: UseFormReturn<SmartVitalsFormValues>;
  recordedVitals: ConsultationVitalsRecord | null;
  isSaving: boolean;
}

export function StartConsultationVitalsSection({
  form,
  recordedVitals,
  isSaving,
}: StartConsultationVitalsSectionProps) {
  const [smartMode, setSmartMode] = useState(true);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showAlerts, setShowAlerts] = useState(true);
  const [isOnSupplementalO2, setIsOnSupplementalO2] = useState(false);
  const quickTypeRef = useRef<HTMLInputElement | null>(null);
  const [quickTypeInput, setQuickTypeInput] = useState("");
  const [showQuickTypeHelp, setShowQuickTypeHelp] = useState(false);

  const values = form.watch();
  const errors = form.formState.errors;
  const measurements = useMemo(
    () => getSmartVitalsMeasurements(values),
    [values],
  );
  const validationIssues = useMemo(
    () => getVitalsValidationIssuesFromFormValues(values),
    [values],
  );
  const clinicalAlerts = useMemo(
    () =>
      getClinicalAlerts(
        measurements.systolic,
        measurements.diastolic,
        measurements.pulse,
        measurements.temp,
        measurements.spo2,
        measurements.respiratoryRate,
        values.painScore,
      ),
    [measurements, values.painScore],
  );
  const news2 = useMemo(
    () =>
      calculateNEWS2(
        measurements.systolic,
        measurements.pulse,
        measurements.temp,
        measurements.spo2,
        measurements.respiratoryRate,
        isOnSupplementalO2,
      ),
    [measurements, isOnSupplementalO2],
  );
  const bmi = useMemo(
    () => calculateBmi(measurements.weight, measurements.height),
    [measurements.height, measurements.weight],
  );
  const quickTypeParsed = useMemo(
    () => parseQuickVitalsInput(quickTypeInput),
    [quickTypeInput],
  );

  const statuses = [
    getVitalStatus("systolic", measurements.systolic),
    getVitalStatus("diastolic", measurements.diastolic),
    getVitalStatus("pulse", measurements.pulse),
    getVitalStatus("temp", measurements.temp),
    getVitalStatus("spo2", measurements.spo2),
    getVitalStatus("respiratoryRate", measurements.respiratoryRate),
  ];

  const warningCount = statuses.filter((status) => status === "warning").length;
  const criticalCount = statuses.filter((status) => status === "critical").length;

  const applyTemplate = (template: ConsultationVitalsTemplate) => {
    form.reset(
      {
        ...form.getValues(),
        ...template.values,
      },
      {
        keepDefaultValues: true,
      },
    );
    setShowTemplates(false);
  };

  const restoreSavedVitals = () => {
    form.reset(toSmartVitalsFormValues(recordedVitals));
  };

  const resetAll = () => {
    form.reset(toSmartVitalsFormValues(null));
    setQuickTypeInput("");
  };

  const applyQuickType = () => {
    if (quickTypeParsed.fieldsFound.length === 0) {
      return;
    }

    const nextValues = {
      ...form.getValues(),
      ...(quickTypeParsed.systolic ? { systolic: quickTypeParsed.systolic } : {}),
      ...(quickTypeParsed.diastolic ? { diastolic: quickTypeParsed.diastolic } : {}),
      ...(quickTypeParsed.pulse ? { pulse: quickTypeParsed.pulse } : {}),
      ...(quickTypeParsed.temp ? { temp: quickTypeParsed.temp } : {}),
      ...(quickTypeParsed.spo2 ? { spo2: quickTypeParsed.spo2 } : {}),
      ...(quickTypeParsed.respiratoryRate
        ? { respiratoryRate: quickTypeParsed.respiratoryRate }
        : {}),
      ...(quickTypeParsed.weight ? { weight: quickTypeParsed.weight } : {}),
      ...(quickTypeParsed.height ? { height: quickTypeParsed.height } : {}),
      ...(quickTypeParsed.painScore !== undefined
        ? { painScore: quickTypeParsed.painScore }
        : {}),
    };

    form.reset(nextValues, {
      keepDefaultValues: true,
      keepDirty: true,
      keepTouched: true,
    });
    void form.trigger();
    setQuickTypeInput("");
  };

  const applyQuickTypePreset = (text: string) => {
    setQuickTypeInput(text);
    quickTypeRef.current?.focus();
  };

  const handleQuickTypeKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      applyQuickType();
      return;
    }

    if (event.key === "Escape") {
      setQuickTypeInput("");
    }
  };

  const bpError =
    errors.systolic?.message || errors.diastolic?.message || undefined;

  const hasAnyAlerts =
    smartMode && (clinicalAlerts.length > 0 || validationIssues.length > 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: smartMode
                ? "rgba(139,92,246,0.15)"
                : "color-mix(in srgb, var(--brand-primary) 15%, transparent)",
            }}
          >
            {smartMode ? (
              <Sparkles className="h-4.5 w-4.5 text-violet-500" />
            ) : (
              <Activity
                className="h-4.5 w-4.5"
                style={{ color: "var(--brand-primary)" }}
              />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {smartMode ? "Smart Vitals" : "Vitals"}
              </h4>
              <button
                type="button"
                onClick={() => setSmartMode((current) => !current)}
                className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.5625rem] transition-all ${
                  smartMode
                    ? "border-violet-200 bg-violet-500/10 text-violet-600 dark:border-violet-800 dark:text-violet-400"
                    : "border-gray-200 bg-gray-100 text-gray-500 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-400"
                }`}
                style={{ fontWeight: 600 }}
              >
                <Sparkles className="h-2.5 w-2.5" />
                {smartMode ? "Smart ON" : "Smart OFF"}
              </button>
            </div>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-zinc-400">
              Capture the same clinical vitals data used in Smart Vitals.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
          {news2 && smartMode && (
            <div className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 dark:border-zinc-700 dark:bg-zinc-800">
              <span
                className="text-[0.5625rem] uppercase text-gray-500 dark:text-zinc-400"
                style={{ fontWeight: 600 }}
              >
                NEWS2
              </span>
              <span className={`text-sm ${news2.colorClassName}`} style={{ fontWeight: 700 }}>
                {news2.score}
              </span>
              <Badge
                variant="outline"
                className={`border-current/30 px-1 py-0 text-[0.5rem] ${news2.colorClassName}`}
              >
                {news2.risk}
              </Badge>
            </div>
          )}
          {criticalCount > 0 && (
            <Badge
              variant="outline"
              className="border-red-200 bg-red-500/10 px-1.5 py-0 text-[0.5625rem] text-red-500 dark:border-red-800"
            >
              <AlertTriangle className="mr-0.5 h-2.5 w-2.5" />
              {criticalCount} Critical
            </Badge>
          )}
          {warningCount > 0 && (
            <Badge
              variant="outline"
              className="border-amber-200 bg-amber-500/10 px-1.5 py-0 text-[0.5625rem] text-amber-600 dark:border-amber-800 dark:text-amber-400"
            >
              <AlertTriangle className="mr-0.5 h-2.5 w-2.5" />
              {warningCount} Warning
            </Badge>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-2 rounded-lg border border-gray-100 bg-gray-50/50 px-3 py-2 dark:border-zinc-800/60 dark:bg-zinc-900/40 sm:items-center">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowTemplates((current) => !current)}
          className="h-7 gap-1.5 border-gray-200 bg-white px-2.5 text-[0.6875rem] dark:border-zinc-700 dark:bg-zinc-800"
        >
          <ClipboardList className="h-3 w-3" />
          Quick Templates
          {showTemplates ? (
            <ChevronUp className="h-3 w-3" />
          ) : (
            <ChevronDown className="h-3 w-3" />
          )}
        </Button>
        {recordedVitals && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={restoreSavedVitals}
            className="h-7 gap-1.5 border-gray-200 bg-white px-2.5 text-[0.6875rem] dark:border-zinc-700 dark:bg-zinc-800"
          >
            <RefreshCw className="h-3 w-3" />
            Restore Saved
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={resetAll}
          className="h-7 gap-1.5 border-gray-200 bg-white px-2.5 text-[0.6875rem] dark:border-zinc-700 dark:bg-zinc-800"
        >
          <RotateCcw className="h-3 w-3" />
          Reset All
        </Button>
        <label className="flex w-full cursor-pointer items-center gap-1.5 sm:ml-auto sm:w-auto">
          <input
            type="checkbox"
            checked={isOnSupplementalO2}
            onChange={(event) => setIsOnSupplementalO2(event.target.checked)}
            className="h-3.5 w-3.5 rounded border-gray-300 dark:border-zinc-600"
          />
          <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
            On Supplemental O2
          </span>
        </label>
      </div>

      {smartMode && (
        <div className="rounded-lg border border-violet-100 bg-violet-50/30 p-3 dark:border-violet-900/40 dark:bg-violet-950/10">
          <div className="relative">
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-violet-200 bg-white/80 px-3 py-2.5 transition-all focus-within:border-violet-400 focus-within:ring-2 focus-within:ring-violet-500/20 dark:border-violet-800/50 dark:bg-zinc-950/80 dark:focus-within:border-violet-600">
              <div className="flex shrink-0 items-center gap-1.5">
                <Keyboard className="h-4 w-4 text-violet-500" />
                <span
                  className="hidden text-[0.625rem] uppercase tracking-wider text-violet-500 sm:inline"
                  style={{ fontWeight: 700 }}
                >
                  Quick Type
                </span>
              </div>
              <input
                ref={quickTypeRef}
                value={quickTypeInput}
                onChange={(event) => setQuickTypeInput(event.target.value)}
                onKeyDown={handleQuickTypeKeyDown}
                onFocus={() => setShowQuickTypeHelp(true)}
                onBlur={() => setTimeout(() => setShowQuickTypeHelp(false), 150)}
                placeholder="120/80 72 98.6 98 16 or bp 130/85 p 78 t 99.2 spo2 96 rr 18"
                className="min-w-[14rem] flex-1 bg-transparent text-sm text-gray-900 outline-none placeholder:text-gray-300 dark:text-white dark:placeholder:text-zinc-600"
              />
              {quickTypeInput && quickTypeParsed.fieldsFound.length > 0 && (
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={applyQuickType}
                  className="flex shrink-0 items-center gap-1 rounded-md px-3 py-1.5 text-[0.6875rem] text-white transition-colors"
                  style={{ backgroundColor: "var(--brand-primary)", fontWeight: 500 }}
                >
                  <CornerDownLeft className="h-3 w-3" />
                  Apply
                </button>
              )}
              {quickTypeInput && quickTypeParsed.fieldsFound.length === 0 && (
                <span className="shrink-0 text-[0.625rem] text-red-400">
                  No fields detected
                </span>
              )}
              <span className="hidden shrink-0 text-[0.625rem] text-gray-300 dark:text-zinc-600 md:inline">
                Enter to apply
              </span>
            </div>

            {quickTypeInput && quickTypeParsed.fieldsFound.length > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="shrink-0 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  Parsed:
                </span>
                {quickTypeParsed.systolic && quickTypeParsed.diastolic && (
                  <span className="inline-flex items-center gap-1 rounded border border-green-200 bg-green-50 px-1.5 py-0.5 text-[0.625rem] text-green-700 dark:border-green-800 dark:bg-green-900/20 dark:text-green-400">
                    <Activity className="h-2.5 w-2.5" />
                    BP {quickTypeParsed.systolic}/{quickTypeParsed.diastolic}
                  </span>
                )}
                {quickTypeParsed.pulse && (
                  <span className="inline-flex items-center gap-1 rounded border border-pink-200 bg-pink-50 px-1.5 py-0.5 text-[0.625rem] text-pink-700 dark:border-pink-800 dark:bg-pink-900/20 dark:text-pink-400">
                    <Heart className="h-2.5 w-2.5" />P {quickTypeParsed.pulse}
                  </span>
                )}
                {quickTypeParsed.temp && (
                  <span className="inline-flex items-center gap-1 rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[0.625rem] text-orange-700 dark:border-orange-800 dark:bg-orange-900/20 dark:text-orange-400">
                    <Thermometer className="h-2.5 w-2.5" />T {quickTypeParsed.temp} F
                  </span>
                )}
                {quickTypeParsed.spo2 && (
                  <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[0.625rem] text-blue-700 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-400">
                    <Droplets className="h-2.5 w-2.5" />
                    SpO2 {quickTypeParsed.spo2}%
                  </span>
                )}
                {quickTypeParsed.respiratoryRate && (
                  <span className="inline-flex items-center gap-1 rounded border border-cyan-200 bg-cyan-50 px-1.5 py-0.5 text-[0.625rem] text-cyan-700 dark:border-cyan-800 dark:bg-cyan-900/20 dark:text-cyan-400">
                    <Wind className="h-2.5 w-2.5" />RR {quickTypeParsed.respiratoryRate}
                  </span>
                )}
                {quickTypeParsed.weight && (
                  <span className="inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-100 px-1.5 py-0.5 text-[0.625rem] text-gray-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    <Weight className="h-2.5 w-2.5" />Wt {quickTypeParsed.weight}kg
                  </span>
                )}
                {quickTypeParsed.height && (
                  <span className="inline-flex items-center gap-1 rounded border border-gray-200 bg-gray-100 px-1.5 py-0.5 text-[0.625rem] text-gray-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                    <Ruler className="h-2.5 w-2.5" />Ht {quickTypeParsed.height}cm
                  </span>
                )}
                {quickTypeParsed.painScore !== undefined && (
                  <span className="inline-flex items-center gap-1 rounded border border-purple-200 bg-purple-50 px-1.5 py-0.5 text-[0.625rem] text-purple-700 dark:border-purple-800 dark:bg-purple-900/20 dark:text-purple-400">
                    <Brain className="h-2.5 w-2.5" />Pain {quickTypeParsed.painScore}/10
                  </span>
                )}
              </div>
            )}

            {(showQuickTypeHelp || quickTypeInput.length > 0) && (
              <div className="mt-2 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="shrink-0 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                    Presets:
                  </span>
                  {quickVitalsInputPresets.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        applyQuickTypePreset(preset.text);
                      }}
                      className="rounded-md border border-gray-200 bg-gray-50 px-2 py-1 text-[0.625rem] text-gray-600 transition-colors hover:border-violet-300 hover:bg-violet-50 hover:text-violet-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:border-violet-700 dark:hover:bg-violet-950/30 dark:hover:text-violet-400"
                      style={{ fontWeight: 500 }}
                    >
                      {preset.label}
                      <span className="ml-1 text-gray-300 dark:text-zinc-600" style={{ fontWeight: 400 }}>
                        ({preset.description})
                      </span>
                    </button>
                  ))}
                </div>
                <div className="px-0.5 text-[0.625rem] leading-relaxed text-gray-400 dark:text-zinc-600">
                  <span style={{ fontWeight: 600 }}>Syntax:</span>{" "}
                  <code className="rounded bg-gray-100 px-1 py-0.5 text-violet-600 dark:bg-zinc-800 dark:text-violet-400">
                    120/80 72 98.6 98 16
                  </code>{" "}
                  (positional: BP Pulse Temp SpO2 RR) or{" "}
                  <code className="rounded bg-gray-100 px-1 py-0.5 text-violet-600 dark:bg-zinc-800 dark:text-violet-400">
                    bp 130/85 p 78 t 99.2 spo2 96 rr 18 wt 72 ht 170 pain 3
                  </code>{" "}
                  (labeled)
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {showTemplates && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-2 rounded-lg border border-gray-100 bg-violet-50/30 p-3 dark:border-zinc-800/60 dark:bg-violet-950/10">
          {quickVitalsTemplates.map((template) => (
            <button
              key={template.id}
              type="button"
              onClick={() => applyTemplate(template)}
              className="flex items-start gap-2.5 rounded-lg border border-gray-200 bg-white p-2.5 text-left transition-colors hover:border-violet-300 hover:bg-violet-50/50 dark:border-zinc-800 dark:bg-black dark:hover:border-violet-700 dark:hover:bg-violet-950/20"
            >
              <TemplateIcon
                icon={template.icon}
                className={`mt-0.5 h-4 w-4 shrink-0 ${template.colorClassName}`}
              />
              <div>
                <div
                  className="text-xs text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {template.label}
                </div>
                <div className="mt-0.5 text-[0.625rem] leading-tight text-gray-500 dark:text-zinc-400">
                  {template.description}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      <div>
        <h4
          className="mb-3 text-[0.6875rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500"
          style={{ fontWeight: 600 }}
        >
          Primary Vitals
        </h4>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-3">
          <VitalsInputCard
            label="Blood Pressure"
            icon={Activity}
            status={
              measurements.systolic > 0
                ? getVitalStatus("systolic", measurements.systolic) === "critical" ||
                  getVitalStatus("diastolic", measurements.diastolic) === "critical"
                  ? "critical"
                  : getVitalStatus("systolic", measurements.systolic) === "warning" ||
                      getVitalStatus("diastolic", measurements.diastolic) === "warning"
                    ? "warning"
                    : "normal"
                : "none"
            }
          >
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Input
                type="number"
                placeholder="120"
                className="h-9 flex-1 text-center"
                disabled={isSaving}
                {...form.register("systolic")}
              />
              <span className="text-lg text-gray-400 dark:text-zinc-500">/</span>
              <Input
                type="number"
                placeholder="80"
                className="h-9 flex-1 text-center"
                disabled={isSaving}
                {...form.register("diastolic")}
              />
              <span className="shrink-0 text-xs text-gray-400 dark:text-zinc-500">
                mmHg
              </span>
            </div>
            {bpError && (
              <p className="mt-1.5 text-[0.625rem] text-red-500">{bpError}</p>
            )}
          </VitalsInputCard>

          <VitalsInputCard
            label="Pulse Rate"
            icon={Heart}
            status={getVitalStatus("pulse", measurements.pulse)}
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                placeholder="72"
                className="h-9 flex-1"
                disabled={isSaving}
                {...form.register("pulse")}
              />
              <span className="shrink-0 text-xs text-gray-400 dark:text-zinc-500">
                bpm
              </span>
            </div>
            {errors.pulse?.message && (
              <p className="mt-1.5 text-[0.625rem] text-red-500">
                {errors.pulse.message}
              </p>
            )}
          </VitalsInputCard>

          <VitalsInputCard
            label="Temperature"
            icon={Thermometer}
            status={getVitalStatus("temp", measurements.temp)}
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                step="0.1"
                placeholder="98.6"
                className="h-9 flex-1"
                disabled={isSaving}
                {...form.register("temp")}
              />
              <span className="shrink-0 text-xs text-gray-400 dark:text-zinc-500">
                F
              </span>
            </div>
            {errors.temp?.message && (
              <p className="mt-1.5 text-[0.625rem] text-red-500">
                {errors.temp.message}
              </p>
            )}
          </VitalsInputCard>

          <VitalsInputCard
            label="SpO2"
            icon={Activity}
            status={getVitalStatus("spo2", measurements.spo2)}
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                placeholder="98"
                className="h-9 flex-1"
                disabled={isSaving}
                {...form.register("spo2")}
              />
              <span className="shrink-0 text-xs text-gray-400 dark:text-zinc-500">
                %
              </span>
            </div>
            {errors.spo2?.message && (
              <p className="mt-1.5 text-[0.625rem] text-red-500">
                {errors.spo2.message}
              </p>
            )}
          </VitalsInputCard>

          <VitalsInputCard
            label="Respiratory Rate"
            icon={Wind}
            status={getVitalStatus("respiratoryRate", measurements.respiratoryRate)}
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                placeholder="16"
                className="h-9 flex-1"
                disabled={isSaving}
                {...form.register("respiratoryRate")}
              />
              <span className="shrink-0 text-xs text-gray-400 dark:text-zinc-500">
                /min
              </span>
            </div>
            {errors.respiratoryRate?.message && (
              <p className="mt-1.5 text-[0.625rem] text-red-500">
                {errors.respiratoryRate.message}
              </p>
            )}
          </VitalsInputCard>

          <VitalsInputCard
            label="Pain Score"
            icon={Brain}
            status={
              values.painScore >= 7
                ? "critical"
                : values.painScore >= 4
                  ? "warning"
                  : values.painScore > 0
                    ? "normal"
                    : "none"
            }
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => (
                <button
                  key={score}
                  type="button"
                  onClick={() =>
                    form.setValue("painScore", score, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  disabled={isSaving}
                  className={`flex h-6 w-6 items-center justify-center rounded text-[0.625rem] transition-all ${
                    score <= values.painScore && values.painScore > 0
                      ? `${painColors[score]} text-white`
                      : "bg-gray-100 text-gray-400 dark:bg-zinc-800 dark:text-zinc-500"
                  } ${isSaving ? "cursor-not-allowed" : "cursor-pointer hover:scale-110"}`}
                  style={{ fontWeight: 700 }}
                >
                  {score}
                </button>
              ))}
            </div>
          </VitalsInputCard>
        </div>
      </div>

      <div>
        <h4
          className="mb-3 text-[0.6875rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500"
          style={{ fontWeight: 600 }}
        >
          Anthropometrics
        </h4>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-3">
          <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
            <div className="mb-3 flex items-center gap-1.5">
              <Weight className="h-4 w-4 text-gray-400 dark:text-zinc-500" />
              <Label className="text-xs text-gray-500 dark:text-zinc-400">
                Weight
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                placeholder="70"
                className="h-9 flex-1"
                disabled={isSaving}
                {...form.register("weight")}
              />
              <span className="shrink-0 text-xs text-gray-400 dark:text-zinc-500">
                kg
              </span>
            </div>
            {errors.weight?.message && (
              <p className="mt-1.5 text-[0.625rem] text-red-500">
                {errors.weight.message}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
            <div className="mb-3 flex items-center gap-1.5">
              <Ruler className="h-4 w-4 text-gray-400 dark:text-zinc-500" />
              <Label className="text-xs text-gray-500 dark:text-zinc-400">
                Height
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                placeholder="170"
                className="h-9 flex-1"
                disabled={isSaving}
                {...form.register("height")}
              />
              <span className="shrink-0 text-xs text-gray-400 dark:text-zinc-500">
                cm
              </span>
            </div>
            {errors.height?.message && (
              <p className="mt-1.5 text-[0.625rem] text-red-500">
                {errors.height.message}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-gray-200 bg-gray-50/50 p-4 dark:border-zinc-800 dark:bg-zinc-900/30">
            <div className="mb-3 flex items-center gap-1.5">
              <Info className="h-4 w-4 text-gray-400 dark:text-zinc-500" />
              <Label className="text-xs text-gray-500 dark:text-zinc-400">
                BMI (Auto)
              </Label>
            </div>
            {bmi.value ? (
              <div className="flex items-center gap-2">
                <span
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {bmi.value}
                </span>
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  kg/m2
                </span>
                <Badge
                  variant="outline"
                  className={`border-current/20 px-1.5 py-0 text-[0.5625rem] ${bmi.colorClassName}`}
                >
                  {bmi.category}
                </Badge>
              </div>
            ) : (
              <span className="text-xs text-gray-300 dark:text-zinc-600">
                Enter weight and height
              </span>
            )}
          </div>
        </div>
      </div>

      {hasAnyAlerts && (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-violet-500" />
              <h4
                className="text-[0.6875rem] uppercase tracking-wider text-violet-600 dark:text-violet-400"
                style={{ fontWeight: 600 }}
              >
                Smart Clinical Alerts
              </h4>
              <Badge
                variant="outline"
                className="border-violet-200 px-1 py-0 text-[0.5rem] text-violet-500 dark:border-violet-800"
              >
                {clinicalAlerts.length + validationIssues.length}
              </Badge>
            </div>
            <button
              type="button"
              onClick={() => setShowAlerts((current) => !current)}
              className="flex items-center gap-0.5 text-[0.625rem] text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300"
            >
              {showAlerts ? "Hide" : "Show"}
              {showAlerts ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          </div>

          {showAlerts && (
            <div className="space-y-2">
              {validationIssues.map((issue, index) => (
                <div
                  key={`${issue.field}-${issue.message}-${index}`}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
                    issue.type === "impossible"
                      ? "border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/20"
                      : "border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/20"
                  }`}
                >
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      issue.type === "impossible" ? "text-red-500" : "text-amber-500"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs ${
                          issue.type === "impossible"
                            ? "text-red-700 dark:text-red-400"
                            : "text-amber-700 dark:text-amber-400"
                        }`}
                        style={{ fontWeight: 600 }}
                      >
                        {issue.type === "impossible"
                          ? "Fix before saving"
                          : "Verify reading"}
                      </span>
                      <Badge
                        variant="outline"
                        className={`px-1 py-0 text-[0.5rem] ${
                          issue.type === "impossible"
                            ? "border-red-300 text-red-500 dark:border-red-700"
                            : "border-amber-300 text-amber-500 dark:border-amber-700"
                        }`}
                      >
                        {issue.type}
                      </Badge>
                    </div>
                    <p
                      className={`mt-0.5 text-[0.6875rem] leading-relaxed ${
                        issue.type === "impossible"
                          ? "text-red-600/80 dark:text-red-400/70"
                          : "text-amber-600/80 dark:text-amber-400/70"
                      }`}
                    >
                      {issue.message}
                    </p>
                  </div>
                </div>
              ))}

              {clinicalAlerts.map((alert, index) => (
                <div
                  key={`${alert.title}-${index}`}
                  className={`flex items-start gap-2.5 rounded-lg border px-3 py-2.5 ${
                    alert.severity === "critical"
                      ? "border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950/20"
                      : alert.severity === "warning"
                        ? "border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/20"
                        : "border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950/20"
                  }`}
                >
                  <ClinicalAlertIcon
                    icon={alert.icon}
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      alert.severity === "critical"
                        ? "text-red-500"
                        : alert.severity === "warning"
                          ? "text-amber-500"
                          : "text-blue-500"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs ${
                          alert.severity === "critical"
                            ? "text-red-700 dark:text-red-400"
                            : alert.severity === "warning"
                              ? "text-amber-700 dark:text-amber-400"
                              : "text-blue-700 dark:text-blue-400"
                        }`}
                        style={{ fontWeight: 600 }}
                      >
                        {alert.title}
                      </span>
                      <Badge
                        variant="outline"
                        className={`px-1 py-0 text-[0.5rem] ${
                          alert.severity === "critical"
                            ? "border-red-300 text-red-500 dark:border-red-700"
                            : alert.severity === "warning"
                              ? "border-amber-300 text-amber-500 dark:border-amber-700"
                              : "border-blue-300 text-blue-500 dark:border-blue-700"
                        }`}
                      >
                        {alert.severity}
                      </Badge>
                    </div>
                    <p
                      className={`mt-0.5 text-[0.6875rem] leading-relaxed ${
                        alert.severity === "critical"
                          ? "text-red-600/80 dark:text-red-400/70"
                          : alert.severity === "warning"
                            ? "text-amber-600/80 dark:text-amber-400/70"
                            : "text-blue-600/80 dark:text-blue-400/70"
                      }`}
                    >
                      {alert.message}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {smartMode && news2 && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
          <div className="mb-2 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-violet-500" />
            <span
              className="text-[0.6875rem] text-gray-700 dark:text-zinc-300"
              style={{ fontWeight: 600 }}
            >
              NEWS2 - National Early Warning Score
            </span>
            <span
              className={`ml-auto text-sm ${news2.colorClassName}`}
              style={{ fontWeight: 700 }}
            >
              {news2.score}/20
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-2">
            {[
              {
                label: "RR",
                value: values.respiratoryRate || "-",
                score: getNews2Param("rr", measurements.respiratoryRate),
              },
              {
                label: "SpO2",
                value: values.spo2 ? `${values.spo2}%` : "-",
                score: getNews2Param("spo2", measurements.spo2),
              },
              {
                label: "O2 Supp",
                value: isOnSupplementalO2 ? "Yes" : "No",
                score: isOnSupplementalO2 ? 2 : 0,
              },
              {
                label: "BP Sys",
                value: values.systolic || "-",
                score: getNews2Param("sys", measurements.systolic),
              },
              {
                label: "Pulse",
                value: values.pulse || "-",
                score: getNews2Param("pulse", measurements.pulse),
              },
              {
                label: "Temp",
                value: values.temp || "-",
                score: getNews2Param("temp", measurements.temp),
              },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded border border-gray-100 bg-white px-1.5 py-1.5 text-center dark:border-zinc-800 dark:bg-black"
              >
                <div
                  className="text-[0.5625rem] uppercase text-gray-400 dark:text-zinc-500"
                  style={{ fontWeight: 500 }}
                >
                  {item.label}
                </div>
                <div
                  className="text-[0.6875rem] text-gray-700 dark:text-zinc-300"
                  style={{ fontWeight: 500 }}
                >
                  {item.value}
                </div>
                <div
                  className={`mt-0.5 text-[0.625rem] ${
                    item.score === 0
                      ? "text-green-500"
                      : item.score <= 1
                        ? "text-amber-500"
                        : "text-red-500"
                  }`}
                  style={{ fontWeight: 700 }}
                >
                  +{item.score}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 text-[0.625rem] leading-relaxed text-gray-400 dark:text-zinc-500">
            <span style={{ fontWeight: 500 }}>Risk:</span>{" "}
            {news2.score <= 4
              ? "Low clinical risk - routine monitoring."
              : news2.score <= 6
                ? "Medium risk - increase monitoring frequency and consider clinical review."
                : "High risk - urgent clinical review required."}
          </div>
        </div>
      )}

      <div>
        <h4
          className="mb-2 text-[0.6875rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500"
          style={{ fontWeight: 600 }}
        >
          Nursing Notes
        </h4>
        <Textarea
          placeholder="Any observations, patient complaints, or notes for the doctor..."
          className="min-h-[60px] text-sm"
          disabled={isSaving}
          {...form.register("notes")}
        />
        {errors.notes?.message && (
          <p className="mt-1.5 text-[0.625rem] text-red-500">{errors.notes.message}</p>
        )}
      </div>

      {!smartMode && (
        <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3 dark:border-blue-900/30 dark:bg-blue-950/20">
          <div className="mb-2 flex items-center gap-1.5">
            <Info className="h-3.5 w-3.5 text-blue-500" />
            <span
              className="text-[0.6875rem] text-blue-700 dark:text-blue-300"
              style={{ fontWeight: 600 }}
            >
              Normal Ranges (Adult)
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-x-4 gap-y-1.5">
            {adultReferenceRanges.map((range) => (
              <div key={range.label} className="flex items-center gap-2 text-[0.625rem]">
                <span
                  className="text-blue-600 dark:text-blue-400"
                  style={{ fontWeight: 600, minWidth: 60 }}
                >
                  {range.label}:
                </span>
                <span className="text-blue-500/80 dark:text-blue-400/70">
                  {range.range}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {recordedVitals?.recordedBy && (
        <div className="flex items-center gap-3 border-t border-gray-100 pt-2 text-[0.6875rem] text-gray-400 dark:border-zinc-800 dark:text-zinc-500">
          <span className="flex items-center gap-1">
            <User className="h-3 w-3" />
            {recordedVitals.recordedBy}
          </span>
          {recordedVitals.recordedAt && (
            <span className="flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {recordedVitals.recordedAt}
            </span>
          )}
        </div>
      )}

      {errors.root?.message && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-800 dark:bg-red-950/20 dark:text-red-400">
          {errors.root.message}
        </div>
      )}
    </div>
  );
}
