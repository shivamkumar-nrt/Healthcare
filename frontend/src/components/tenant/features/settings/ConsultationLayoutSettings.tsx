"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Reorder, useDragControls } from "motion/react";
import {
  Check,
  GripVertical,
  LayoutList,
  Printer,
  RotateCcw,
  Save,
  Stethoscope,
} from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { useTheme as useBranding } from "@/contexts/ThemeContext";
import { Switch } from "@/components/ui/switch";
import {
  PrintDesignFullPreview,
  PrintDesignThumbnail,
} from "./PrintDesignPreview";
import { buildSampleSummaryView } from "@/components/tenant/features/consultations/consultation-print-sample";
import {
  CONSULTATION_SECTION_MODE_OPTIONS,
  sectionModeOf,
  sectionStateForMode,
  type ConsultationSectionMode,
} from "./consultation-section-mode";
import {
  CONSULTATION_PRINTABLE_SECTION_IDS,
  CONSULTATION_SECTION_DEFINITIONS,
} from "@/components/tenant/features/consultations/consultation-sections";
import {
  CONSULTATION_PRINT_TEMPLATES,
  CONSULTATION_PRINT_TEMPLATE_OPTIONS,
  DEFAULT_CONSULTATION_PRINT_TEMPLATE,
  isConsultationPrintTemplate,
  type ConsultationPrintTemplate,
} from "@/components/tenant/features/consultations/consultation-print-templates";
import {
  settingsService,
  type ConsultationSectionLayoutState,
  type UpdateConsultationLayoutSettingsDto,
} from "@/services/settings.service";

const sectionStateSchema = z.object({
  enabled: z.boolean(),
  defaultOpen: z.boolean(),
  showInPrint: z.boolean(),
});

const consultationLayoutSchema = z.object({
  sections: z.record(z.string(), sectionStateSchema),
  printTemplate: z.enum(CONSULTATION_PRINT_TEMPLATES),
});

type ConsultationLayoutFormValues = z.infer<typeof consultationLayoutSchema>;

// Canonical fallback order + a quick id -> label lookup.
const DEFAULT_SECTION_ORDER = CONSULTATION_SECTION_DEFINITIONS.map(
  (section) => section.id as string,
);
const SECTION_LABELS: Record<string, string> = Object.fromEntries(
  CONSULTATION_SECTION_DEFINITIONS.map((section) => [
    section.id,
    section.label,
  ]),
);

function buildDefaultValues(): ConsultationLayoutFormValues {
  return {
    sections: CONSULTATION_SECTION_DEFINITIONS.reduce(
      (state, section) => {
        state[section.id] = {
          enabled: true,
          defaultOpen: true,
          showInPrint: true,
        };
        return state;
      },
      {} as ConsultationLayoutFormValues["sections"],
    ),
    printTemplate: DEFAULT_CONSULTATION_PRINT_TEMPLATE,
  };
}

// Resolve the display order from a persisted sections map, sorting by the
// stored `order` (falling back to the canonical index for records saved before
// ordering existed).
function resolveSectionOrder(
  sections: Record<string, { order?: number }> | undefined,
): string[] {
  return [...DEFAULT_SECTION_ORDER].sort((left, right) => {
    const leftOrder =
      sections?.[left]?.order ?? DEFAULT_SECTION_ORDER.indexOf(left);
    const rightOrder =
      sections?.[right]?.order ?? DEFAULT_SECTION_ORDER.indexOf(right);
    if (leftOrder !== rightOrder) {
      return leftOrder - rightOrder;
    }
    return (
      DEFAULT_SECTION_ORDER.indexOf(left) - DEFAULT_SECTION_ORDER.indexOf(right)
    );
  });
}

function sameOrder(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((id, i) => id === right[i]);
}

export function ConsultationLayoutSettings() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  // Saving needs the settings update permission; without it the page is
  // read-only, so the Reset / Save buttons are hidden.
  const { can } = useAuth();
  const canUpdateSettings = can("settings.general", "update");
  const form = useForm<ConsultationLayoutFormValues>({
    resolver: zodResolver(consultationLayoutSchema),
    defaultValues: buildDefaultValues(),
  });
  const {
    formState: { isDirty, isSubmitting },
    handleSubmit,
    reset,
    setValue,
    control,
  } = form;
  const sections = useWatch({ control, name: "sections" });
  const printTemplate = useWatch({ control, name: "printTemplate" });

  // Section order is tracked outside react-hook-form (drag-drop array). We keep
  // an `initialOrder` snapshot so Save/Reset can react to order changes too.
  const [order, setOrder] = useState<string[]>(DEFAULT_SECTION_ORDER);
  const [initialOrder, setInitialOrder] = useState<string[]>(
    DEFAULT_SECTION_ORDER,
  );
  const isOrderDirty = !sameOrder(order, initialOrder);
  const isDirtyOverall = isDirty || isOrderDirty;

  useEffect(() => {
    settingsService
      .getConsultationLayoutSettings()
      .then((settings) => {
        const defaults = buildDefaultValues();
        const merged = { ...defaults.sections };
        for (const section of CONSULTATION_SECTION_DEFINITIONS) {
          const stored = settings.sections?.[section.id];
          if (stored) {
            merged[section.id] = {
              enabled: stored.enabled ?? true,
              defaultOpen: stored.defaultOpen ?? true,
              showInPrint: stored.showInPrint ?? true,
            };
          }
        }
        reset({
          sections: merged,
          printTemplate: isConsultationPrintTemplate(settings.printTemplate)
            ? settings.printTemplate
            : DEFAULT_CONSULTATION_PRINT_TEMPLATE,
        });
        const nextOrder = resolveSectionOrder(settings.sections);
        setOrder(nextOrder);
        setInitialOrder(nextOrder);
      })
      .catch((error: unknown) => {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load consultation layout settings",
        );
      });
  }, [reset]);

  const onSubmit = handleSubmit(async (values) => {
    const payload: UpdateConsultationLayoutSettingsDto = {
      sections: order.reduce(
        (acc, sectionId, index) => {
          const state = values.sections[sectionId];
          acc[sectionId] = {
            enabled: state?.enabled ?? true,
            defaultOpen: state?.defaultOpen ?? true,
            showInPrint: state?.showInPrint ?? true,
            order: index,
          };
          return acc;
        },
        {} as Record<string, ConsultationSectionLayoutState>,
      ),
      printTemplate: values.printTemplate,
    };
    const updated =
      await settingsService.updateConsultationLayoutSettings(payload);
    const defaults = buildDefaultValues();
    const merged = { ...defaults.sections };
    for (const section of CONSULTATION_SECTION_DEFINITIONS) {
      const stored = updated.sections?.[section.id];
      if (stored) {
        merged[section.id] = {
          enabled: stored.enabled ?? true,
          defaultOpen: stored.defaultOpen ?? true,
          showInPrint: stored.showInPrint ?? true,
        };
      }
    }
    reset({
      sections: merged,
      printTemplate: isConsultationPrintTemplate(updated.printTemplate)
        ? updated.printTemplate
        : DEFAULT_CONSULTATION_PRINT_TEMPLATE,
    });
    const nextOrder = resolveSectionOrder(updated.sections);
    setOrder(nextOrder);
    setInitialOrder(nextOrder);
    toast.success("Consultation layout settings saved");
  });

  // The print designs drawn on a sample consultation in the clinic's own
  // branding, without the sections switched off the print.
  const branding = useBranding();
  const unprinted = useMemo(
    () =>
      new Set(
        CONSULTATION_PRINTABLE_SECTION_IDS.filter(
          (sectionId) => sections?.[sectionId]?.showInPrint === false,
        ),
      ),
    [sections],
  );
  const sampleViewFor = useCallback(
    (template: ConsultationPrintTemplate) =>
      buildSampleSummaryView({
        template,
        hidden: unprinted,
        clinic: {
          name: branding.appName,
          logoUrl: branding.logoUrl || null,
          primaryColor: branding.primaryColor,
          secondaryColor: branding.secondaryColor,
          accentColor: branding.accentColor,
        },
      }),
    [
      unprinted,
      branding.appName,
      branding.logoUrl,
      branding.primaryColor,
      branding.secondaryColor,
      branding.accentColor,
    ],
  );
  const [fullPreview, setFullPreview] =
    useState<ConsultationPrintTemplate | null>(null);
  const selectTemplate = (template: ConsultationPrintTemplate) =>
    setValue("printTemplate", template, {
      shouldDirty: true,
      shouldValidate: true,
    });

  const handleReset = () => {
    reset();
    setOrder(initialOrder);
  };

  return (
    <>
      <PageHeader
        title="Consultation Layout"
        breadcrumbs={[
          { label: "Administration" },
          { label: "Consultation Layout" },
        ]}
        actions={[
          ...(canUpdateSettings
            ? [
                {
                  label: "Reset",
                  icon: RotateCcw,
                  onClick: handleReset,
                  variant: "outline" as const,
                  disabled: !isDirtyOverall || isSubmitting,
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
        <section className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden">
          <div className="px-4 py-4 border-b border-gray-100 dark:border-zinc-800/50 flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-sky-50 dark:bg-sky-950/30 text-sky-600 dark:text-sky-300 flex items-center justify-center">
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm text-gray-900 dark:text-white font-semibold">
                Consultation print design
              </h2>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 max-w-3xl">
                The default design of the consultation summary — its preview and
                the PDF that prints or downloads. A doctor can still switch
                design for one print from the preview. Click a preview to see it
                full screen; it shows a sample consultation.
              </p>
            </div>
          </div>
          <div
            role="radiogroup"
            aria-label="Consultation print design"
            className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            {CONSULTATION_PRINT_TEMPLATE_OPTIONS.map((option) => {
              const selected = printTemplate === option.value;
              return (
                <div
                  key={option.value}
                  className={`flex flex-col gap-3 rounded-lg border p-3 transition-colors ${
                    selected
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-1 ring-[var(--brand-primary)]"
                      : "border-gray-200 hover:border-gray-300 dark:border-zinc-800 dark:hover:border-zinc-700"
                  }`}
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => selectTemplate(option.value)}
                    className="text-left cursor-pointer"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-gray-900 dark:text-white">
                        {option.label}
                      </span>
                      {selected ? (
                        <Check className="h-4 w-4 text-[var(--brand-primary)]" />
                      ) : null}
                    </span>
                    <span className="mt-1 block text-xs text-gray-500 dark:text-zinc-400">
                      {option.description}
                    </span>
                  </button>
                  <PrintDesignThumbnail
                    view={sampleViewFor(option.value)}
                    label={option.label}
                    onOpen={() => setFullPreview(option.value)}
                  />
                </div>
              );
            })}
          </div>
        </section>

        <PrintDesignFullPreview
          template={fullPreview}
          viewFor={sampleViewFor}
          selectedTemplate={printTemplate}
          canSelect={canUpdateSettings}
          onSelect={selectTemplate}
          onNavigate={setFullPreview}
          onClose={() => setFullPreview(null)}
        />

        <form
          className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden"
          onSubmit={onSubmit}
        >
          <div className="px-4 py-4 border-b border-gray-100 dark:border-zinc-800/50 flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-sky-50 dark:bg-sky-950/30 text-sky-600 dark:text-sky-300 flex items-center justify-center">
              <Stethoscope className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm text-gray-900 dark:text-white font-semibold">
                Consultation accordion sections
              </h2>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 max-w-3xl">
                Set each section to Open (expanded by default), Collapsed (shown
                but closed until clicked) or Hidden. Drag the handle to set the
                order sections appear in. Hidden sections are hidden for every
                doctor in this clinic. Print chooses what appears on the printed
                consultation summary.
              </p>
            </div>
          </div>

          <div className="px-4 py-2 border-b border-gray-100 dark:border-zinc-800/50 hidden md:flex items-center text-[0.6875rem] uppercase tracking-wide text-gray-400 dark:text-zinc-500">
            <span className="flex-1">Section</span>
            <span className="w-[16.5rem] text-center">Status</span>
            <span className="w-24 text-center">Print</span>
          </div>

          <Reorder.Group
            as="div"
            axis="y"
            values={order}
            onReorder={setOrder}
            className="divide-y divide-gray-100 dark:divide-zinc-800/50"
          >
            {order.map((sectionId, index) => {
              const state = sections?.[sectionId];
              const enabled = state?.enabled ?? true;
              const defaultOpen = state?.defaultOpen ?? true;
              const showInPrint = state?.showInPrint ?? true;
              return (
                <SortableSectionRow
                  key={sectionId}
                  sectionId={sectionId}
                  label={SECTION_LABELS[sectionId] ?? sectionId}
                  index={index}
                  mode={sectionModeOf({ enabled, defaultOpen })}
                  printable={CONSULTATION_PRINTABLE_SECTION_IDS.includes(
                    sectionId,
                  )}
                  showInPrint={showInPrint}
                  onTogglePrint={(checked) =>
                    setValue(`sections.${sectionId}.showInPrint`, checked, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  onModeChange={(mode) => {
                    const next = sectionStateForMode(mode, {
                      enabled,
                      defaultOpen,
                    });
                    setValue(`sections.${sectionId}.enabled`, next.enabled, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                    setValue(
                      `sections.${sectionId}.defaultOpen`,
                      next.defaultOpen,
                      { shouldDirty: true, shouldValidate: true },
                    );
                  }}
                />
              );
            })}
          </Reorder.Group>
        </form>
      </div>
    </>
  );
}

function SortableSectionRow({
  sectionId,
  label,
  index,
  mode,
  onModeChange,
  printable,
  showInPrint,
  onTogglePrint,
}: {
  sectionId: string;
  label: string;
  index: number;
  mode: ConsultationSectionMode;
  onModeChange: (mode: ConsultationSectionMode) => void;
  printable: boolean;
  showInPrint: boolean;
  onTogglePrint: (checked: boolean) => void;
}) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      as="div"
      value={sectionId}
      dragListener={false}
      dragControls={dragControls}
      transition={{ duration: 0.18, ease: "easeInOut" }}
      whileDrag={{ scale: 1.01, zIndex: 30 }}
      className="relative bg-white dark:bg-black px-4 py-3 flex flex-col gap-3 md:flex-row md:items-center"
    >
      <div className="flex-1 flex items-center gap-3">
        <button
          type="button"
          aria-label={`Drag to reorder ${label}`}
          title="Drag to reorder"
          onPointerDown={(event) => {
            event.preventDefault();
            dragControls.start(event);
          }}
          className="flex h-7 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-gray-300 transition-colors hover:text-gray-500 active:cursor-grabbing dark:text-zinc-600 dark:hover:text-zinc-300"
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="h-7 w-7 rounded-md bg-gray-50 dark:bg-zinc-900 text-gray-400 dark:text-zinc-500 flex items-center justify-center text-xs font-medium">
          {index + 1}
        </div>
        <div className="flex items-center gap-2">
          <LayoutList className="h-4 w-4 text-gray-400 dark:text-zinc-500" />
          <span className="text-sm text-gray-900 dark:text-white font-medium">
            {label}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-3 md:gap-0">
        {/* One control for both flags: Hidden, Collapsed (shown, closed) or
          Open (shown, expanded). */}
        <div
          role="radiogroup"
          aria-label={`${label} status`}
          className="inline-flex w-full md:w-[16.5rem] shrink-0 rounded-md border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 p-0.5"
        >
          {CONSULTATION_SECTION_MODE_OPTIONS.map((option) => {
            const selected = option.value === mode;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onModeChange(option.value)}
                className={`flex-1 h-8 rounded px-2 text-xs font-medium transition-colors cursor-pointer ${
                  selected
                    ? option.value === "hidden"
                      ? "bg-white dark:bg-black text-gray-700 dark:text-zinc-200 shadow-sm ring-1 ring-gray-200 dark:ring-zinc-700"
                      : "bg-[var(--brand-primary)] text-white shadow-sm"
                    : "text-gray-500 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {/* On the printed consultation summary. Observations, Referral and the
          Doctor Note never print, so they have nothing to switch. */}
        <div className="flex shrink-0 items-center justify-center gap-2 md:w-24">
          <span className="text-xs text-gray-500 dark:text-zinc-400 md:hidden">
            Print
          </span>
          {printable ? (
            <Switch
              checked={showInPrint}
              onCheckedChange={onTogglePrint}
              showStateLabel={false}
              aria-label={`Print ${label}`}
              title={showInPrint ? "On the print" : "Left off the print"}
            />
          ) : (
            <span
              className="text-[0.6875rem] text-gray-400 dark:text-zinc-500"
              title="Not part of the printed summary"
            >
              Not printed
            </span>
          )}
        </div>
      </div>
    </Reorder.Item>
  );
}
