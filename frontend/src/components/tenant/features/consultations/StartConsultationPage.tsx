"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import {
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Reorder, useDragControls } from "motion/react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  CheckCircle,
  XCircle,
  X,
  Save,
  AlertTriangle,
  Loader2,
  Lock,
  Stethoscope,
  Activity,
  Pill,
  FlaskConical,
  ArrowRightLeft,
  CalendarClock,
  FileText,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  Timer,
  Video,
  MapPin,
  Hash,
  Droplets,
  ArrowLeft,
  Eye,
  Printer,
  Search,
  GripVertical,
  Sparkles,
  Brain,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  PenLine,
  CornerDownLeft,
  ExternalLink,
  Upload,
  Copy,
  Download,
  PlusCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { normalizeAssetUrl } from "@/lib/asset-url";
import { Badge } from "@/components/ui/badge";
import { PrescriptionHistory } from "./components/PrescriptionHistory";
import {
  ClinicalSummaryPanel,
  StructuredAiSummary,
} from "./components/ClinicalSummaryPanel";
import { LabReportsHistory } from "./components/LabReportsHistory";
import { OutsideLabReports } from "./components/OutsideLabReports";
import {
  InvoicesHistory,
  ProceduresHistory,
} from "./components/ProcedureInvoiceHistory";
import { PatientNotesHistory } from "./components/PatientNotesHistory";
import { pickNewMedications } from "./prescription-history.helpers";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  MODAL_HEADER_BAND_CLASS,
  MODAL_HEADER_CLOSE_CLASS,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useParams } from "next/navigation";
import { toast } from "sonner";
import type { PrescriptionTemplate } from "@/services/prescription-templates.service";
import { PrescriptionTemplateMenu } from "./PrescriptionTemplateMenu";
import { PrescriptionTemplateSuggestion } from "./PrescriptionTemplateSuggestion";
import { mergeTemplateRows } from "./prescription-templates.helpers";
import { usePrescriptionTemplates } from "./use-prescription-templates";
import { VoiceVisualizer, useVoiceVisualizer } from "react-voice-visualizer";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  useOpdConsultationRecord,
  type ConsultationRecord,
} from "@/components/tenant/features/consultations/consultation-records";
import {
  appointmentsService,
  type AppointmentClinicalSummary,
  type AppointmentFollowUpFrequency,
  type AppointmentPatientSidebarHistory,
  type AppointmentPatientSidebarTimelineItem,
  type AppointmentPrescriptionDetail,
  type ConsultationSummaryView,
  type PatientJourneySummarySection,
  type PatientProcedureNote,
} from "@/services/appointments.service";
import { ConsultationSummaryPreview } from "./print-templates/ConsultationSummaryPreview";
import {
  CONSULTATION_PRINT_TEMPLATE_OPTIONS,
  isConsultationPrintTemplate,
  type ConsultationPrintTemplate,
} from "./consultation-print-templates";
import {
  buildPdfUrlWithDisposition,
  downloadPdf,
  openInlinePdf,
} from "@/lib/document-pdf";
import { isDoctorRoleName } from "@/lib/tenant-doctor-role";
import {
  pharmacyService,
  type PharmacyMedicineSuggestion,
} from "@/services/pharmacy.service";
import { describeMedicineStock } from "@/components/tenant/features/consultations/prescription-stock.helpers";
import { medicalMastersService } from "@/services/medical-masters.service";
import { useAiPrescriptionSession } from "@/components/tenant/features/consultations/use-ai-prescription-session";
import {
  buildDiagnosisItems,
  buildStartConsultationPrescriptionPayload,
  extractStartConsultationDraftFromAiState,
  filterMedicationSuggestions,
  hasPersistableAiState,
  mapPrescriptionDetailToStartConsultationState,
  mergeMedicineCatalogues,
  mergeStartConsultationAiState,
} from "@/components/tenant/features/consultations/start-consultation-prescription.helpers";
import {
  diagnosisKey,
  getDiagnosisSuggestions,
} from "@/components/tenant/features/consultations/start-consultation-diagnosis.helpers";
import { DiagnosisGradingPanel } from "@/components/tenant/features/consultations/components/DiagnosisGradingPanel";
import {
  appendCommaSeparatedUniqueValue,
  getNamedMedicalMasterSuggestions,
} from "@/components/tenant/features/consultations/start-consultation-medical-masters.helpers";
import {
  formatPatientSidebarDate,
  formatPatientSidebarTimeRange,
  mapPatientSidebarPaymentLabel,
  mapPatientSidebarStatusLabel,
} from "@/components/tenant/features/consultations/start-consultation-patient-sidebar.helpers";
import {
  smartVitalsSchema,
  toSmartVitalsFormValues,
  type SmartVitalsFormValues,
} from "@/components/tenant/features/consultations/consultation-vitals.helpers";
import { getStartConsultationEntitlements } from "@/components/tenant/features/consultations/start-consultation-entitlements";
import {
  advanceConsultationToCompleted,
  completeConsultationStartWithVitals,
  saveConsultationStartVitals,
} from "@/components/tenant/features/consultations/start-consultation-vitals.actions";
import { PatientEducationCanvas } from "@/components/tenant/components/PatientEducationCanvas";
import { ConsultationAdvisedProcedures } from "@/components/tenant/features/consultations/ConsultationAdvisedProcedures";
import { useDebouncedAutosave } from "@/components/tenant/features/consultations/use-debounced-autosave";
import { AutosaveIndicator } from "@/components/tenant/features/consultations/AutosaveIndicator";
import { ConsultationSymptomsTable } from "@/components/tenant/features/consultations/ConsultationSymptomsTable";
import { symptomName } from "@/components/tenant/features/consultations/consultation-symptoms.helpers";
import {
  SIDE_PANEL_DEFAULT_WIDTH,
  SIDE_PANEL_KEY_STEP,
  SIDE_PANEL_STORAGE_KEY,
  clampSidePanelWidth,
  readStoredSidePanelWidth,
} from "@/components/tenant/features/consultations/consultation-split.helpers";
import {
  ManualPrescriptionTable,
  type PrescriptionTableMedicine,
  type PrescriptionTableRow,
} from "@/components/tenant/features/consultations/ManualPrescriptionTable";
import {
  toLegacyProcedureFields,
  type AdvisedProcedureDraft,
} from "@/components/tenant/features/consultations/consultation-advised-procedures.helpers";
import { ConsultationLabOrderPanel } from "@/components/tenant/features/consultations/ConsultationLabOrderPanel";
import {
  buildConsultationLabOrderPayload,
  buildPreviousLabTests,
  createEmptyConsultationLabOrderDraft,
  getConsultationLabOrderSubtotal,
  mapLabOrderToConsultationDraft,
  splitConsultationLabOrders,
  type ConsultationLabOrderDraft,
} from "@/components/tenant/features/consultations/consultation-lab-orders.helpers";
import {
  mapLinkedProcedureToDraft,
  type ConsultationProcedureDraft,
} from "@/components/tenant/features/consultations/consultation-procedures.helpers";
import { procedureCatalogService } from "@/services/procedure-catalog.service";
import { labService, type LabOrder, type LabTest } from "@/services/lab.service";
import { settingsService } from "@/services/settings.service";
import {
  listExternalPrescriptions,
  updatePatientNotes,
  uploadExternalPrescription,
  type PatientPrescriptionDocument,
} from "@/services/patients.service";
import { CONSULTATION_SECTION_DEFINITIONS } from "@/components/tenant/features/consultations/consultation-sections";
import {
  clearConsultationStart,
  engagedAtFromHistory,
  isPlausibleConsultationStart,
  readStoredConsultationStart,
  resolveConsultationStart,
  storeConsultationStart,
} from "@/components/tenant/features/consultations/consultation-timer.helpers";
import {
  calculateFollowUpDate,
  followUpAvailabilityError,
  formatFollowUpDateLabel,
  formatFollowUpInterval,
  todayDateKey,
  type FollowUpFrequency,
} from "@/components/tenant/features/consultations/follow-up-date.helpers";
import {
  canOverrideUnpaidConsultationStart,
  unpaidStartReasonFormSchema,
  unpaidStartReasonOptions,
  type UnpaidStartReasonFormValues,
} from "@/components/tenant/features/schedule/ScheduleCalendarStatus.helpers";
import { splitConsultTypeNote } from "./patient-notes.helpers";
import { isOnOrBeforeToday } from "./procedure-invoice-history.helpers";
import type { DosingFill } from "./medicine-dosing.helpers";
import { useMedicineDosingSuggestions } from "./use-medicine-dosing-suggestions";
import { ConsultationReferralPanel } from "./ConsultationReferralPanel";
import { formatReferralDiagnosis } from "./consultation-referral.helpers";
import { displayRef, joinRefs } from "@/lib/display-ref";

// â"€â"€ Types â"€â"€
interface PrescriptionItem {
  id: string;
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
  /** "After Meal", "At Bedtime"; empty when not chosen. */
  timing?: string;
  /** A delayed start, "Day 3"; empty means from today. */
  startFrom?: string;
  type?: string;
  route?: string;
  rawText?: string;
  source?: "manual" | "ai" | "smart";
  medicineId?: string;
  /** What a dosing suggestion filled in; only shown, never saved. */
  dosingFill?: DosingFill;
}

interface ConsultationProcedureOption {
  id: string;
  name: string;
  code?: string;
  /** Null on a default row such as Aesthetic Consultation. */
  departmentId: string | null;
  departmentName?: string | null;
  totalCost?: number | null;
}

interface DiagnosisItem {
  id: string;
  code: string;
  description: string;
  type: string;
  /** Grading template for this diagnosis; null when it has none. */
  category?: string | null;
  severeByDefinition?: boolean;
}

interface NamedMedicalMasterSuggestion {
  name: string;
  description?: string | null;
}

// â"€â"€ Consultation Timer â"€â"€
function ConsultationTimer({ startedAt }: { startedAt: Date }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt.getTime()) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  return (
    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-green-500/10 border border-green-200 dark:border-green-800">
      <Timer className="w-3.5 h-3.5 text-green-600 dark:text-green-400" />
      <span
        className="text-sm text-green-700 dark:text-green-400"
        style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
      >
        {formatted}
      </span>
    </div>
  );
}

// â"€â"€ Section Card â"€â"€
// â"€â"€ Draggable Section Reordering â"€â"€
const SectionDragContext = createContext<any>(null);

// Per-doctor storage key — each doctor's arrangement is saved independently.
function getConsultationSectionOrderStorageKey(doctorId: string): string {
  return `klinivate:consultation-section-order:doctor:${doctorId}:v1`;
}

const DEFAULT_CONSULTATION_SECTION_ORDER = CONSULTATION_SECTION_DEFINITIONS.map(
  (section) => section.id,
);

// Merge a persisted order with the known defaults so that newly added or
// removed sections never break the layout (unknown ids dropped, missing ids
// appended in their default position). `baseOrder` is the clinic-wide admin
// order — missing/new sections fall into their admin-configured slot rather
// than the hardcoded canonical one.
function normalizeConsultationSectionOrder(
  stored: unknown,
  baseOrder: string[] = DEFAULT_CONSULTATION_SECTION_ORDER,
): string[] {
  const known = new Set<string>(DEFAULT_CONSULTATION_SECTION_ORDER);
  const seen = new Set<string>();
  const next: string[] = [];

  if (Array.isArray(stored)) {
    for (const id of stored) {
      if (typeof id === "string" && known.has(id) && !seen.has(id)) {
        next.push(id);
        seen.add(id);
      }
    }
  }

  // A section the stored order has never seen (one added since it was saved)
  // goes in after its neighbour in the base order, not to the bottom.
  baseOrder.forEach((id, index) => {
    if (!known.has(id) || seen.has(id)) return;
    const before = baseOrder
      .slice(0, index)
      .reverse()
      .find((candidate) => seen.has(candidate));
    next.splice(before ? next.indexOf(before) + 1 : 0, 0, id);
    seen.add(id);
  });

  // Safety net: append any known section not covered by `baseOrder`.
  for (const id of DEFAULT_CONSULTATION_SECTION_ORDER) {
    if (!seen.has(id)) {
      next.push(id);
      seen.add(id);
    }
  }

  return next;
}

function DraggableConsultationSection({
  value,
  children,
}: {
  value: string;
  children: React.ReactNode;
}) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      as="div"
      value={value}
      dragListener={false}
      dragControls={dragControls}
      transition={{ duration: 0.18, ease: "easeInOut" }}
      whileDrag={{ scale: 1.01, zIndex: 30 }}
      className="relative"
    >
      <SectionDragContext.Provider value={dragControls}>
        {children}
      </SectionDragContext.Provider>
    </Reorder.Item>
  );
}

// â"€â"€ Draggable Manual Prescription (left composer) â"€â"€
const RxDragContext = createContext<any>(null);

function DraggableRxCard({
  value,
  children,
}: {
  value: PrescriptionItem;
  children: React.ReactNode;
}) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      as="div"
      value={value}
      dragListener={false}
      dragControls={dragControls}
      transition={{ duration: 0.18, ease: "easeInOut" }}
      whileDrag={{ scale: 1.01, zIndex: 30 }}
      className="relative"
    >
      <RxDragContext.Provider value={dragControls}>
        {children}
      </RxDragContext.Provider>
    </Reorder.Item>
  );
}

function RxDragHandle() {
  const dragControls = useContext(RxDragContext);
  if (!dragControls) {
    return null;
  }
  return (
    <button
      type="button"
      aria-label="Drag to reorder prescription"
      title="Drag to reorder"
      onPointerDown={(event) => {
        event.preventDefault();
        dragControls.start(event);
      }}
      className="flex h-5 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-gray-300 transition-colors hover:text-gray-500 active:cursor-grabbing dark:text-zinc-600 dark:hover:text-zinc-300"
    >
      <GripVertical className="h-3.5 w-3.5" />
    </button>
  );
}

// â"€â"€ Section Card â"€â"€
function SectionCard({
  icon: Icon,
  title,
  children,
  defaultOpen = true,
  actions,
  containerClassName,
  openSignal,
}: {
  icon: any;
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  actions?: React.ReactNode;
  containerClassName?: string;
  // A changing value force-expands the card (e.g. picking a prescription mode
  // from the panel dropdown). The card otherwise keeps its own open state and
  // still honours the admin's default-open setting.
  openSignal?: number;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [lastOpenSignal, setLastOpenSignal] = useState(openSignal);
  const toggleOpen = () => setIsOpen((prev) => !prev);
  // Force-expand when the parent bumps openSignal. Adjusting state during render
  // (rather than in an effect) is React's recommended pattern for reacting to a
  // prop change and avoids a cascading re-render.
  if (openSignal !== undefined && openSignal !== lastOpenSignal) {
    setLastOpenSignal(openSignal);
    setIsOpen(true);
  }
  const dragControls = useContext(SectionDragContext);

  return (
    <div
      className={`border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden ${containerClassName ?? ""}`}
    >
      <div className="flex items-center justify-between gap-2 px-4 py-3 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {dragControls ? (
            <button
              type="button"
              aria-label={`Drag to reorder ${title}`}
              title="Drag to reorder"
              onPointerDown={(event) => {
                event.preventDefault();
                dragControls.start(event);
              }}
              className="flex h-6 w-5 shrink-0 cursor-grab touch-none items-center justify-center rounded text-gray-300 transition-colors hover:text-gray-500 active:cursor-grabbing dark:text-zinc-600 dark:hover:text-zinc-300"
            >
              <GripVertical className="h-4 w-4" />
            </button>
          ) : null}
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
            onClick={toggleOpen}
            aria-expanded={isOpen}
          >
            <Icon
              className="w-4 h-4 shrink-0"
              style={{ color: "var(--brand-primary)" }}
            />
            <span
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {title}
            </span>
          </button>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {actions}
          <button
            type="button"
            className="flex h-6 w-6 items-center justify-center text-gray-400 dark:text-zinc-500"
            onClick={toggleOpen}
            aria-label={isOpen ? `Collapse ${title}` : `Expand ${title}`}
            aria-expanded={isOpen}
          >
            {isOpen ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>
      {isOpen && (
        <div className="px-4 pb-4 border-t border-gray-100 dark:border-zinc-800/50 pt-3">
          {children}
        </div>
      )}
    </div>
  );
}

function useDebouncedValue<T>(value: T, delayMs = 350) {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [delayMs, value]);

  return debouncedValue;
}

function MedicalMasterChipInput({
  items,
  searchValue,
  onSearchChange,
  onAddItem,
  onRemoveItem,
  placeholder,
  suggestions,
  showSuggestions,
  setShowSuggestions,
  isLoading,
  emptyState,
}: {
  items: string[];
  searchValue: string;
  onSearchChange: (value: string) => void;
  onAddItem: (value: string) => void;
  onRemoveItem: (value: string) => void;
  placeholder: string;
  suggestions: NamedMedicalMasterSuggestion[];
  showSuggestions: boolean;
  setShowSuggestions: (value: boolean) => void;
  isLoading: boolean;
  emptyState: string;
}) {
  return (
    <div className="space-y-2">
      {items.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {items.map((item) => (
            <Badge
              key={item}
              variant="outline"
              className="gap-1 rounded-full px-2.5 py-1 text-xs"
            >
              <span>{item}</span>
              <button
                type="button"
                className="rounded-full text-gray-400 hover:text-red-500"
                onClick={() => onRemoveItem(item)}
                aria-label={`Remove ${item}`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : null}

      <div className="relative">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
        <Input
          placeholder={placeholder}
          value={searchValue}
          onChange={(event) => {
            onSearchChange(event.target.value);
            setShowSuggestions(true);
          }}
          onFocus={() => setShowSuggestions(true)}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 200)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") {
              return;
            }

            event.preventDefault();
            const firstSuggestion = suggestions[0];
            if (firstSuggestion) {
              onAddItem(firstSuggestion.name);
              return;
            }

            if (searchValue.trim()) {
              onAddItem(searchValue.trim());
            }
          }}
          className="h-8 pl-8 text-sm"
        />

        {showSuggestions &&
          (isLoading || suggestions.length > 0 || searchValue.trim()) && (
            <div className="absolute top-full left-0 right-0 mt-1 z-50 max-h-48 overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
              {isLoading ? (
                <div className="px-3 py-2 text-sm text-gray-500 dark:text-zinc-400">
                  Loading suggestions...
                </div>
              ) : suggestions.length > 0 ? (
                suggestions.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    className="flex w-full items-start gap-2 border-b border-gray-100 px-3 py-2 text-left text-sm last:border-b-0 hover:bg-gray-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      onAddItem(item.name);
                    }}
                  >
                    <div className="min-w-0">
                      <p className="text-gray-900 dark:text-white">
                        {item.name}
                      </p>
                      {item.description ? (
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {item.description}
                        </p>
                      ) : null}
                    </div>
                  </button>
                ))
              ) : (
                <div className="px-3 py-2 text-sm text-gray-500 dark:text-zinc-400">
                  {emptyState}
                </div>
              )}
            </div>
          )}
      </div>
    </div>
  );
}

const patientSidebarStatusStyles: Record<
  string,
  { bg: string; text: string; border: string }
> = {
  Waiting: {
    bg: "bg-amber-500/10",
    text: "text-amber-600 dark:text-amber-400",
    border: "border-amber-200 dark:border-amber-800",
  },
  "Checked-In": {
    bg: "bg-teal-500/10",
    text: "text-teal-600 dark:text-teal-400",
    border: "border-teal-200 dark:border-teal-800",
  },
  "In-Progress": {
    bg: "bg-blue-500/10",
    text: "text-blue-600 dark:text-blue-400",
    border: "border-blue-200 dark:border-blue-800",
  },
  Completed: {
    bg: "bg-emerald-500/10",
    text: "text-emerald-600 dark:text-emerald-400",
    border: "border-emerald-200 dark:border-emerald-800",
  },
  Cancelled: {
    bg: "bg-red-500/10",
    text: "text-red-500 dark:text-red-400",
    border: "border-red-200 dark:border-red-800",
  },
  "No-Show": {
    bg: "bg-gray-500/10",
    text: "text-gray-500 dark:text-zinc-400",
    border: "border-gray-200 dark:border-zinc-700",
  },
};

function mapConsultationLabelToAppointmentStatus(
  statusLabel: string,
):
  | "scheduled"
  | "checked_in"
  | "in_consultation"
  | "completed"
  | "cancelled"
  | "no_show" {
  switch (statusLabel) {
    case "Checked-In":
      return "checked_in";
    case "In-Progress":
      return "in_consultation";
    case "Completed":
      return "completed";
    case "Cancelled":
      return "cancelled";
    case "No-Show":
      return "no_show";
    default:
      return "scheduled";
  }
}

const patientSidebarPaymentStyles: Record<
  string,
  { bg: string; text: string; border: string }
> = {
  Paid: {
    bg: "bg-emerald-500/10",
    text: "text-emerald-600 dark:text-emerald-400",
    border: "border-emerald-200 dark:border-emerald-800",
  },
  Partial: {
    bg: "bg-orange-500/10",
    text: "text-orange-600 dark:text-orange-400",
    border: "border-orange-200 dark:border-orange-800",
  },
  Pending: {
    bg: "bg-amber-500/10",
    text: "text-amber-600 dark:text-amber-400",
    border: "border-amber-200 dark:border-amber-800",
  },
  "Refund Pending": {
    bg: "bg-rose-500/10",
    text: "text-rose-600 dark:text-rose-400",
    border: "border-rose-200 dark:border-rose-800",
  },
  Cancelled: {
    bg: "bg-gray-500/10",
    text: "text-gray-500 dark:text-zinc-400",
    border: "border-gray-200 dark:border-zinc-700",
  },
};

function PatientSidebarStatusBadge({
  status,
}: {
  status: AppointmentPatientSidebarTimelineItem["status"];
}) {
  const label = mapPatientSidebarStatusLabel(status);
  const style =
    patientSidebarStatusStyles[label] ?? patientSidebarStatusStyles.Waiting;

  return (
    <Badge
      variant="outline"
      className={`text-[0.625rem] px-2 py-0.5 ${style.bg} ${style.text} ${style.border}`}
    >
      {label}
    </Badge>
  );
}

function PatientSidebarPaymentBadge({
  paymentStatus,
}: {
  paymentStatus: string | null;
}) {
  const label = mapPatientSidebarPaymentLabel(paymentStatus);
  if (!label) {
    return null;
  }

  const style =
    patientSidebarPaymentStyles[label] ?? patientSidebarPaymentStyles.Pending;

  return (
    <Badge
      variant="outline"
      className={`text-[0.625rem] px-2 py-0.5 ${style.bg} ${style.text} ${style.border}`}
    >
      {label}
    </Badge>
  );
}

function PatientSidebarSkeleton() {
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
        <div className="h-3 w-28 rounded bg-gray-200 dark:bg-zinc-800" />
        <div className="mt-4 space-y-2">
          <div className="h-8 rounded bg-gray-100 dark:bg-zinc-900" />
          <div className="h-8 rounded bg-gray-100 dark:bg-zinc-900" />
          <div className="h-8 rounded bg-gray-100 dark:bg-zinc-900" />
        </div>
      </div>
      <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
        <div className="h-3 w-24 rounded bg-gray-200 dark:bg-zinc-800" />
        <div className="mt-4 space-y-3">
          <div className="h-20 rounded bg-gray-100 dark:bg-zinc-900" />
          <div className="h-20 rounded bg-gray-100 dark:bg-zinc-900" />
        </div>
      </div>
    </div>
  );
}

// Left-side consultation panel loading state — mirrors the right-side
// PatientSidebarSkeleton block style so both panels shimmer identically.
function ConsultationPanelSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
        <div className="flex items-center gap-3">
          <div className="h-8 w-8 rounded-md bg-gray-200 dark:bg-zinc-800" />
          <div className="h-3 w-36 rounded bg-gray-200 dark:bg-zinc-800" />
          <div className="ml-auto h-3 w-3 rounded bg-gray-200 dark:bg-zinc-800" />
        </div>
        <div className="mt-4 h-16 rounded bg-gray-100 dark:bg-zinc-900" />
      </div>
      {Array.from({ length: 7 }).map((_, index) => (
        <div
          key={index}
          className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black"
        >
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded-md bg-gray-200 dark:bg-zinc-800" />
            <div className="h-3 w-28 rounded bg-gray-200 dark:bg-zinc-800" />
            <div className="ml-auto h-3 w-3 rounded bg-gray-200 dark:bg-zinc-800" />
          </div>
        </div>
      ))}
    </div>
  );
}

function PrescriptionComposerSkeleton() {
  return (
    <div className="mb-3 space-y-3">
      <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-center gap-3">
          <Skeleton className="h-14 w-14 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-72 max-w-full" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
          <Skeleton className="h-7 w-16 rounded-md" />
        </div>
        <div className="mt-4 rounded-lg border border-gray-100 p-3 dark:border-zinc-800">
          <Skeleton className="h-3 w-24" />
          <div className="mt-3 space-y-2">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-11/12" />
            <Skeleton className="h-3 w-8/12" />
          </div>
        </div>
      </div>
      <div className="space-y-2 rounded-md border border-gray-100 p-3 dark:border-zinc-800">
        <Skeleton className="h-3 w-20" />
        <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
          <Skeleton className="h-7 w-full" />
          <Skeleton className="h-7 w-full" />
        </div>
      </div>
    </div>
  );
}

function PatientJourneyItemCard({
  item,
  isExpanded,
  onToggle,
}: {
  item: AppointmentPatientSidebarTimelineItem;
  isExpanded: boolean;
  onToggle: () => void;
}) {
  const hasClinicalDetails =
    Boolean(item.vitals) ||
    item.diagnosis.length > 0 ||
    item.prescriptionMedications.length > 0 ||
    item.labOrders.length > 0 ||
    Boolean(item.notes) ||
    Boolean(item.followUpDate) ||
    Boolean(item.paymentStatus);

  return (
    <div className="rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
      <button
        type="button"
        className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left"
        onClick={onToggle}
        aria-expanded={isExpanded}
      >
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {formatPatientSidebarDate(item.appointmentDate)}
            </p>
            <PatientSidebarStatusBadge status={item.status} />
            {item.tokenNumber ? (
              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0">
                <Hash className="mr-1 h-2.5 w-2.5" />
                {item.tokenNumber}
              </Badge>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-zinc-400">
            <span>
              {formatPatientSidebarTimeRange(item.startTime, item.endTime)}
            </span>
            <span>{item.doctorName}</span>
            <span>{item.branchName}</span>
            <span>{item.visitType}</span>
            <span className="inline-flex items-center gap-1">
              {item.mode === "Video" ? (
                <Video className="h-3 w-3" />
              ) : (
                <MapPin className="h-3 w-3" />
              )}
              {item.mode}
            </span>
          </div>
          {item.chiefComplaint ? (
            <p className="text-xs text-gray-700 dark:text-zinc-300 line-clamp-2">
              {item.chiefComplaint}
            </p>
          ) : null}
        </div>
        <div className="shrink-0 pt-0.5 text-gray-400 dark:text-zinc-500">
          {isExpanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </div>
      </button>

      {isExpanded ? (
        <div className="space-y-3 border-t border-gray-100 px-4 py-3 dark:border-zinc-800">
          {item.vitals ? (
            <div className="rounded-md border border-gray-100 bg-gray-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Vitals
              </p>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-700 dark:text-zinc-300">
                <span>BP {item.vitals.bp}</span>
                <span>Pulse {item.vitals.pulse}</span>
                <span>Temp {item.vitals.temp}</span>
                <span>SpO2 {item.vitals.spo2}%</span>
                <span>Wt {item.vitals.weight} kg</span>
                <span>Ht {item.vitals.height} cm</span>
              </div>
            </div>
          ) : null}

          {item.diagnosis.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Diagnosis
              </p>
              <div className="flex flex-wrap gap-1.5">
                {item.diagnosis.map((diagnosis) => (
                  <Badge
                    key={diagnosis}
                    variant="outline"
                    className="text-[0.625rem]"
                  >
                    {diagnosis}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {item.prescriptionMedications.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Medications
              </p>
              <div className="flex flex-wrap gap-1.5">
                {item.prescriptionMedications.map((medication) => (
                  <Badge
                    key={medication}
                    variant="outline"
                    className="text-[0.625rem]"
                  >
                    {medication}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {item.labOrders.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Lab Orders
              </p>
              <div className="flex flex-wrap gap-1.5">
                {item.labOrders.map((labOrder) => (
                  <Badge
                    key={labOrder}
                    variant="outline"
                    className="text-[0.625rem]"
                  >
                    {labOrder}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {item.notes ? (
            <div className="space-y-1">
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Notes
              </p>
              <p className="text-xs text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">
                {item.notes}
              </p>
            </div>
          ) : null}

          {item.followUpDate || item.paymentStatus ? (
            <div className="flex flex-wrap items-center gap-2">
              {item.followUpDate ? (
                <Badge variant="outline" className="text-[0.625rem] px-2 py-0.5">
                  <CalendarClock className="mr-1 h-3 w-3" />
                  Follow-up {formatPatientSidebarDate(item.followUpDate)}
                </Badge>
              ) : null}
              <PatientSidebarPaymentBadge paymentStatus={item.paymentStatus} />
            </div>
          ) : null}

          {!hasClinicalDetails ? (
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              No additional details captured for this visit.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const PATIENT_JOURNEY_PAGE_SIZE = 10;
// Tab order/labels per clinic requirement: Prescriptions, Notes,
// AI Summary, Lab Reports, Procedures, Invoices. The "prescriptions" section is
// backed by the patient-wide prescriptions journey endpoint (full medication
// detail); the AI Summary tab reads the same prescriptions + lab + procedure
// data for both its deterministic aggregate and its on-demand LLM narrative.
const patientJourneySections = [
  { id: "prescriptions", label: "Prescriptions" },
  { id: "notes", label: "Notes" },
  { id: "ai-summaries", label: "AI Summary" },
  { id: "lab-orders", label: "Lab Reports" },
  { id: "procedures", label: "Procedures" },
  { id: "invoices", label: "Invoices" },
] as const;
type PatientJourneySectionId = (typeof patientJourneySections)[number]["id"];

function createEmptyPatientJourneySectionState() {
  return {
    items: [],
    page: 0,
    hasMore: true,
    isLoading: false,
    isLoaded: false,
    totalItems: 0,
    error: null,
  };
}

function createEmptyPatientJourneyState() {
  return {
    prescriptions: createEmptyPatientJourneySectionState(),
    notes: createEmptyPatientJourneySectionState(),
    "ai-summaries": createEmptyPatientJourneySectionState(),
    invoices: createEmptyPatientJourneySectionState(),
    "lab-orders": createEmptyPatientJourneySectionState(),
    procedures: createEmptyPatientJourneySectionState(),
  };
}

// Per-tab AI summary label + blurb. Kept beside the component so a new tab
// cannot be wired up without deciding what its summary actually describes.
const PATIENT_JOURNEY_SUMMARY_COPY: Record<
  PatientJourneySummarySection,
  { title: string; description: string }
> = {
  prescriptions: {
    title: "AI Prescription Summary",
    description:
      "Repeat and long-term medications, dose changes, and drugs started then stopped.",
  },
  doctors: {
    title: "AI Doctors Summary",
    description:
      "Which clinicians and specialities this patient sees, and how continuous their care has been.",
  },
  notes: {
    title: "AI Notes Summary",
    description:
      "How the presenting complaints evolved across visits, with recurring symptoms and diagnoses.",
  },
  "lab-orders": {
    title: "AI Lab Reports Summary",
    description:
      "Abnormal results flagged explicitly, and how repeated parameters trend over time.",
  },
  procedures: {
    title: "AI Procedures Summary",
    description:
      "What was performed and its status, including anything still scheduled or cancelled.",
  },
  invoices: {
    title: "AI Invoices Summary",
    description:
      "What has been billed, what is outstanding, and any overdue or partly paid invoice.",
  },
};

/**
 * Compact on-demand summary for a single Full Patient Data tab. Collapsed to a
 * one-line trigger so the tab's list stays at the top of the panel; the card
 * only opens once there is something to show. Self-contained state so the
 * parent never re-renders, and the LLM is only called on an explicit click
 * (cost-control) - same rule as the combined narrative in the AI Summary tab.
 */
function PatientJourneySectionSummary({
  consultationId,
  section,
}: {
  consultationId: string;
  section: PatientJourneySummarySection;
}) {
  // The section summary endpoint takes any of these; a role with none of them
  // would only be refused, so it gets no button.
  const { can } = useAuth();
  const canGenerateSummary =
    can("opd.appointment", "booking") ||
    can("opd.consultation", ["emr", "view"]) ||
    can("diagnostics.laboratory", ["orders", "results"]) ||
    can("procedure.workflow", "read") ||
    can("finance.billing", "invoice");
  const [isGenerating, setIsGenerating] = useState(false);
  const [summary, setSummary] = useState<AppointmentClinicalSummary | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const copy = PATIENT_JOURNEY_SUMMARY_COPY[section];

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);
    try {
      const result = await appointmentsService.getPatientJourneySectionSummary(
        consultationId,
        section,
      );
      setSummary(result);
    } catch (generateError) {
      setError(
        generateError instanceof Error
          ? generateError.message
          : "Unable to generate AI summary",
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const isOpen = Boolean(summary) || Boolean(error) || isGenerating;

  if (!canGenerateSummary) {
    return null;
  }

  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => void handleGenerate()}
        disabled={isGenerating}
        className="flex w-full items-center gap-2 rounded-lg border border-violet-200 bg-violet-50/50 px-3 py-2 text-left transition-colors hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-70 dark:border-violet-900/50 dark:bg-violet-950/20 dark:hover:bg-violet-950/30"
      >
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-600 dark:text-violet-400" />
        <span
          className="text-[0.6875rem] text-gray-900 dark:text-white"
          style={{ fontWeight: 600 }}
        >
          {isGenerating
            ? "Generating…"
            : summary
              ? `Regenerate ${copy.title.replace("AI ", "")}`
              : copy.title}
        </span>
        {!isOpen ? (
          <span className="ml-auto truncate text-[0.625rem] text-gray-500 dark:text-zinc-400">
            {copy.description}
          </span>
        ) : null}
      </button>

      {isOpen ? (
        <div className="mt-1.5 rounded-lg border border-violet-200 bg-violet-50/50 px-3 py-2.5 dark:border-violet-900/50 dark:bg-violet-950/20">
          {error ? (
            <p className="text-xs text-red-500 dark:text-red-400">{error}</p>
          ) : summary ? (
            <StructuredAiSummary result={summary} />
          ) : (
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              Reading this patient&apos;s records…
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function isPatientJourneyPermissionError(error: unknown) {
  const message = String(error ?? "").toLowerCase();
  return message.includes("forbidden") || message.includes("permission");
}

function ProcedureNoteCard({
  label,
  procedures,
  instructions,
}: {
  label: string;
  procedures: string[];
  instructions: string;
}) {
  return (
    <div className="rounded-md border border-gray-200 bg-gray-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/30">
      <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
        {label}
      </p>
      {procedures.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {procedures.map((procedure) => (
            <Badge
              key={procedure}
              variant="outline"
              className="text-[0.625rem] px-1.5 py-0"
            >
              {procedure}
            </Badge>
          ))}
        </div>
      ) : null}
      {instructions.trim() ? (
        <div className="mt-1.5">
          <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
            Instructions
          </p>
          <p className="mt-0.5 whitespace-pre-wrap text-xs text-gray-600 dark:text-zinc-300">
            {instructions}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function PatientJourneyFullDataList({
  section,
  state,
  onRetry,
  onLoadMore,
  onCopyPrescription,
  prescribedMedicationNames,
  leadingContent,
  observations,
  consultationDate,
  consultationId,
  currentVisitNote,
}: {
  section: string;
  state: {
    items: any[];
    hasMore: boolean;
    isLoading: boolean;
    isLoaded: boolean;
    totalItems: number;
    error: string | null;
  };
  onRetry: () => void;
  onLoadMore: () => void;
  onCopyPrescription?: (medications: any[]) => void;
  /** Medicines already on this visit's prescription, so history can say so. */
  prescribedMedicationNames?: string[];
  leadingContent?: React.ReactNode;
  /** The patient's Observations, shown once at the top of Notes. */
  observations?: string;
  /** The consultation's date: Invoices lists only those up to it. */
  consultationDate?: string;
  /** This consultation: Lab Reports puts its own orders first. */
  consultationId?: string;
  /** This consultation's notes as they stand on screen, for Notes. */
  currentVisitNote?: React.ComponentProps<typeof PatientNotesHistory>["currentVisit"];
}) {
  const handleScroll = (event: { currentTarget: HTMLDivElement }) => {
    const target = event.currentTarget;
    if (
      target.scrollTop + target.clientHeight >= target.scrollHeight - 24 &&
      state.hasMore &&
      !state.isLoading
    ) {
      onLoadMore();
    }
  };

  const isPermissionError = isPatientJourneyPermissionError(state.error);

  return (
    <div className="max-h-[360px] overflow-y-auto pr-1" onScroll={handleScroll}>
      {leadingContent}
      {state.error ? (
        <div className="rounded-md border border-dashed border-gray-200 px-3 py-4 text-center dark:border-zinc-800">
          <p className="text-sm text-gray-700 dark:text-zinc-300">
            {isPermissionError ? "Permission required" : "Unable to load data"}
          </p>
          <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
            {isPermissionError
              ? "This section needs additional access."
              : state.error}
          </p>
          {!isPermissionError ? (
            <Button
              type="button"
              variant="outline"
              className="mt-3 h-7 text-xs"
              onClick={onRetry}
            >
              <RefreshCw className="mr-1.5 h-3 w-3" />
              Retry
            </Button>
          ) : null}
        </div>
      ) : null}

      {!state.error &&
      !state.isLoading &&
      state.isLoaded &&
      !state.items.length &&
      // Outside lab reports may render nothing, so Lab Reports keeps its own
      // empty message for the clinic's orders.
      (!leadingContent || section === "lab-orders") &&
      // The summary above already says when there is nothing on record.
      section !== "ai-summaries" ? (
        <div className="rounded-md border border-dashed border-gray-200 px-3 py-4 text-center dark:border-zinc-800">
          <p className="text-sm text-gray-700 dark:text-zinc-300">
            No records found
          </p>
          <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
            No patient data is available for this section yet.
          </p>
        </div>
      ) : null}

      {!state.error && section === "prescriptions" ? (
        // One fold per visit day, newest first — the cards were a flat run of
        // every medicine the patient was ever given.
        // This visit's prescription, then past ones up to the consultation's
        // date; nothing dated later (27-10-2026).
        (() => {
          const isThisVisit = (rx: any) =>
            Boolean(consultationId) && rx.appointmentId === consultationId;
          const thisVisit = state.items.filter(isThisVisit);
          const past = state.items.filter(
            (rx: any) =>
              !isThisVisit(rx) &&
              (!consultationDate ||
                !rx.visitDate ||
                isOnOrBeforeToday(rx.visitDate, consultationDate)),
          );
          const heading = (label: string) => (
            <p
              className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400"
              style={{ fontWeight: 600 }}
            >
              {label}
            </p>
          );
          return (
            <div className="space-y-3">
              {thisVisit.length ? (
                <div className="space-y-1.5">
                  {heading("This visit")}
                  <PrescriptionHistory
                    prescriptions={thisVisit}
                    onCopyPrescription={onCopyPrescription}
                    prescribedMedicationNames={prescribedMedicationNames}
                  />
                </div>
              ) : null}
              {past.length ? (
                <div className="space-y-1.5">
                  {heading("Past visits")}
                  <PrescriptionHistory
                    prescriptions={past}
                    onCopyPrescription={onCopyPrescription}
                    prescribedMedicationNames={prescribedMedicationNames}
                  />
                </div>
              ) : null}
            </div>
          );
        })()
      ) : null}

      {!state.error && section === "lab-orders" ? (
        // One fold per order: every result with its range and flag, and the
        // report file the lab uploaded.
        // This visit's orders, then past ones up to the consultation's date;
        // nothing dated later (27-10-2026).
        (() => {
          const thisVisit = state.items.filter(
            (order: any) => consultationId && order.consultationId === consultationId,
          );
          const past = state.items.filter(
            (order: any) =>
              !(consultationId && order.consultationId === consultationId) &&
              (!consultationDate ||
                isOnOrBeforeToday(order.orderDate, consultationDate)),
          );
          const heading = (label: string) => (
            <p
              className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400"
              style={{ fontWeight: 600 }}
            >
              {label}
            </p>
          );
          if (!thisVisit.length && !past.length) {
            return state.items.length ? (
              <p className="rounded-md border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
                No lab tests on this or earlier visits.
              </p>
            ) : null;
          }
          return (
            <div className="space-y-3">
              {thisVisit.length ? (
                <div className="space-y-1.5">
                  {heading("This visit")}
                  <LabReportsHistory orders={thisVisit} />
                </div>
              ) : null}
              {past.length ? (
                <div className="space-y-1.5">
                  {heading("Past lab tests")}
                  <LabReportsHistory orders={past} />
                </div>
              ) : null}
            </div>
          );
        })()
      ) : null}

      {!state.error && section === "procedures" ? (
        // One fold per sitting: what the procedure is, and what was recorded.
        // This visit's and past sittings only, never ones still to come.
        state.items.some((item: any) => isOnOrBeforeToday(item.scheduledDate)) ? (
          <ProceduresHistory
            procedures={state.items.filter((item: any) =>
              isOnOrBeforeToday(item.scheduledDate),
            )}
          />
        ) : state.items.length && !leadingContent ? (
          <p className="rounded-md border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
            No procedures on this or earlier visits.
          </p>
        ) : null
      ) : null}

      {!state.error && section === "invoices" ? (
        // One fold per invoice: line items, totals, payments, what is due.
        // Invoices up to the consultation's date only (27-10-2026).
        (() => {
          const invoices = consultationDate
            ? state.items.filter((item: any) =>
                isOnOrBeforeToday(item.invoiceDate, consultationDate),
              )
            : state.items;
          return invoices.length ? (
            <InvoicesHistory invoices={invoices} />
          ) : state.items.length ? (
            <p className="rounded-md border border-dashed border-gray-200 px-3 py-4 text-center text-xs text-gray-500 dark:border-zinc-800 dark:text-zinc-400">
              No invoices up to this consultation&apos;s date.
            </p>
          ) : null;
        })()
      ) : null}

      {!state.error && section === "notes" ? (
        // One fold per visit, each note labelled with what kind it is.
        <PatientNotesHistory
          notes={state.items}
          observations={observations}
          currentVisit={currentVisitNote}
          upTo={consultationDate}
        />
      ) : null}

      {!state.error && section === "ai-summaries" ? (
        <div className="space-y-2">
          {state.items.map((item: any) => {
            if (section === "ai-summaries") {
              return (
                <div
                  key={item.appointmentId}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-3 text-xs dark:border-zinc-800 dark:bg-black"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p
                        className="text-sm text-gray-900 dark:text-white"
                        style={{ fontWeight: 600 }}
                      >
                        {formatPatientSidebarDate(item.appointmentDate)}
                      </p>
                      <p className="mt-1 text-gray-500 dark:text-zinc-400">
                        {formatPatientSidebarTimeRange(
                          item.startTime,
                          item.endTime,
                        )}{" "}
                        | {item.doctorName} | {item.departmentName}
                      </p>
                    </div>
                    <Badge
                      variant="outline"
                      className="shrink-0 text-[0.625rem] px-2 py-0.5"
                    >
                      {item.reportReady ? "Ready" : item.reportStep || "Draft"}
                    </Badge>
                  </div>

                  {item.summaryText ? (
                    <p className="mt-3 whitespace-pre-wrap text-gray-700 dark:text-zinc-300">
                      {item.summaryText}
                    </p>
                  ) : null}

                  {item.sections.length ? (
                    <div className="mt-3 space-y-2">
                      {item.sections.map((sectionItem: any) => (
                        <div
                          key={`${item.appointmentId}-${sectionItem.label}`}
                          className="space-y-1"
                        >
                          <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                            {sectionItem.label}
                          </p>
                          <div className="space-y-1 text-gray-700 dark:text-zinc-300">
                            {sectionItem.values.map(
                              (value: string, valueIndex: number) => (
                                <p
                                  key={`${item.appointmentId}-${sectionItem.label}-${valueIndex}`}
                                >
                                  {value}
                                </p>
                              ),
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {item.suggestions.length ? (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {item.suggestions.map((suggestion: string) => (
                        <Badge
                          key={`${item.appointmentId}-suggestion-${suggestion}`}
                          variant="outline"
                          className="text-[0.625rem]"
                        >
                          {suggestion}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  {item.transcript.length ? (
                    <p className="mt-3 line-clamp-3 text-gray-500 dark:text-zinc-400">
                      {item.transcript.join(" ")}
                    </p>
                  ) : null}
                </div>
              );
            }

            return null;
          })}
        </div>
      ) : null}

      {/* For every tab: the next page loading, and the way to ask for it. */}
      {!state.error && state.isLoading ? (
        <div className="mt-2 space-y-2">
          <Skeleton className="h-16 w-full rounded-lg" />
          <Skeleton className="h-16 w-full rounded-lg" />
        </div>
      ) : null}

      {!state.error &&
      !state.isLoading &&
      state.hasMore &&
      state.items.length ? (
        <Button
          type="button"
          variant="outline"
          className="mt-2 h-8 w-full text-xs"
          onClick={onLoadMore}
        >
          Load more
        </Button>
      ) : null}
    </div>
  );
}

type PrescriptionComposerMode = "quick" | "ai" | null;
type SmartContext =
  | "medication"
  | "strength"
  | "frequency"
  | "duration"
  | "instructions"
  | "freetext";

const freqMap: Record<string, string> = {
  OD: "Once daily",
  BD: "Twice daily",
  TDS: "Thrice daily",
  QID: "Four times daily",
  SOS: "As needed",
  HS: "At bedtime",
  STAT: "Immediately",
  "1-0-0": "Morning",
  "0-1-0": "Afternoon",
  "0-0-1": "Night",
  "1-0-1": "Morning and night",
  "1-1-1": "Three times daily",
};

const typeShortMap: Record<string, string> = {
  tab: "Tablet",
  cap: "Capsule",
  syr: "Syrup",
  inj: "Injection",
  drop: "Drops",
  crm: "Cream",
  oint: "Ointment",
  inh: "Inhaler",
  patch: "Patch",
  pwd: "Powder",
};

const detectSmartContext = (
  text: string,
  medicationDB: PharmacyMedicineSuggestion[],
): {
  context: SmartContext;
  currentToken: string;
  beforeToken: string;
  medicine: PharmacyMedicineSuggestion | null;
} => {
  const trimmed = text.trimEnd();
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return {
      context: "medication",
      currentToken: "",
      beforeToken: "",
      medicine: null,
    };
  }

  let searchStart = 0;
  const firstLower = tokens[0]?.toLowerCase() || "";
  if (typeShortMap[firstLower]) {
    searchStart = 1;
  }

  let foundMedicine: PharmacyMedicineSuggestion | null = null;
  let medicineTokenCount = 0;
  const searchTokens = tokens.slice(searchStart);

  for (let len = Math.min(searchTokens.length, 4); len >= 1; len -= 1) {
    const candidate = searchTokens.slice(0, len).join(" ");
    const match = medicationDB.find(
      (medicine) => medicine.name.toLowerCase() === candidate.toLowerCase(),
    );
    if (match) {
      foundMedicine = match;
      medicineTokenCount = len;
      break;
    }
  }

  if (!foundMedicine) {
    const typePrefixLength = searchStart > 0 ? tokens[0].length + 1 : 0;
    return {
      context: "medication",
      currentToken: text.slice(typePrefixLength).trimStart(),
      beforeToken: text.slice(0, typePrefixLength),
      medicine: null,
    };
  }

  const afterMedicineTokens = tokens.slice(searchStart + medicineTokenCount);
  const endsWithSpace = text.endsWith(" ");
  const lastToken = endsWithSpace
    ? ""
    : afterMedicineTokens[afterMedicineTokens.length - 1] || "";
  const beforeLast = endsWithSpace
    ? text
    : text.slice(0, text.length - lastToken.length);
  const afterText = afterMedicineTokens.join(" ");
  const hasStrength = /\d+\.?\d*\s*(mg|mcg|ml|units|u|%|g|iu)/i.test(afterText);
  const hasFrequency = /\b(\d-\d-\d(-\d)?|OD|BD|TDS|QID|SOS|HS|STAT)\b/i.test(
    afterText,
  );
  const hasDuration = /\b\d+\s*(days?|weeks?|months?)\b/i.test(afterText);
  const hasInstructionDash = /\s-\s/.test(afterText);

  if (hasInstructionDash) {
    const dashIndex = text.lastIndexOf(" - ");
    return {
      context: "instructions",
      currentToken: text.slice(dashIndex + 3),
      beforeToken: text.slice(0, dashIndex + 3),
      medicine: foundMedicine,
    };
  }

  if (!hasStrength) {
    return {
      context: "strength",
      currentToken: lastToken,
      beforeToken: beforeLast,
      medicine: foundMedicine,
    };
  }

  if (!hasFrequency) {
    return {
      context: "frequency",
      currentToken: lastToken,
      beforeToken: beforeLast,
      medicine: foundMedicine,
    };
  }

  if (!hasDuration) {
    return {
      context: "duration",
      currentToken: lastToken,
      beforeToken: beforeLast,
      medicine: foundMedicine,
    };
  }

  return {
    context: "instructions",
    currentToken: lastToken,
    beforeToken: beforeLast,
    medicine: foundMedicine,
  };
};

function AiAnalyzingStatus() {
  const words = ["AI", "is", "analyzing", "transcript", "context"];

  return (
    <span className="relative inline-flex max-w-full items-center overflow-hidden rounded-sm align-bottom">
      <span className="sr-only">AI is analyzing transcript context</span>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-[var(--brand-primary)]/45 to-transparent"
        style={{ animation: "ai-analysis-sweep 1.45s ease-in-out infinite" }}
      />
      <span
        aria-hidden="true"
        className="relative z-10 inline-flex flex-wrap gap-1"
      >
        {words.map((word, index) => (
          <span
            key={word}
            className="text-gray-900 dark:text-white"
            style={{
              animation: "ai-analysis-word 1.45s ease-in-out infinite",
              animationDelay: `${index * 0.12}s`,
              fontWeight: 600,
            }}
          >
            {word}
          </span>
        ))}
      </span>
      <style jsx>{`
        @keyframes ai-analysis-sweep {
          0% {
            transform: translateX(0);
            opacity: 0;
          }
          20% {
            opacity: 1;
          }
          100% {
            transform: translateX(430%);
            opacity: 0;
          }
        }

        @keyframes ai-analysis-word {
          0%,
          100% {
            color: inherit;
            opacity: 0.62;
          }
          42% {
            color: var(--brand-primary);
            opacity: 1;
          }
        }
      `}</style>
    </span>
  );
}

function StartConsultationWorkspace({
  consultation,
}: {
  consultation: ConsultationRecord;
}) {
  const { activeBranch, isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  // The patient's record opens over the consultation, not in place of it.
  const { openPatientDetail } = usePatientDetailModal();
  const { user, permissionSlugs, permissionsLoading, can } = useAuth();
  // Doctors capture procedures as a quick free-text list (type + Enter); other
  // roles keep the full scheduling flow.
  const isDoctorUser = isDoctorRoleName(user?.role?.name);
  const { canUseLabOrders, canUseProcedures } =
    getStartConsultationEntitlements(can);
  // An outside prescription is filed through the prescription-upload
  // endpoint, which takes the EMR permission alone.
  const canUploadExternalPrescription = can("opd.consultation", "emr");
  // Referring from inside the consultation is part of writing it.
  const canReferFromConsultation = can("opd.consultation", "emr");

  // Consultation state
  // Runs from the consultation's real start until it is completed: a reload
  // or leaving the page and coming back must not reset it (see helpers).
  const [startedAt, setStartedAt] = useState(() => new Date());
  useEffect(() => {
    let cancelled = false;
    const appointmentId = consultation.id;
    const stored = readStoredConsultationStart(appointmentId);
    const apply = (engagedAt: number | null) => {
      const start = resolveConsultationStart({
        stored,
        engagedAt,
        now: Date.now(),
      });
      storeConsultationStart(appointmentId, start);
      if (!cancelled) setStartedAt(new Date(start));
    };
    if (isPlausibleConsultationStart(stored, Date.now())) {
      apply(null);
    } else {
      appointmentsService
        .getAppointmentStatusHistory(appointmentId)
        .then((history) => apply(engagedAtFromHistory(history)))
        .catch(() => apply(null));
    }
    return () => {
      cancelled = true;
    };
  }, [consultation.id]);
  const [activeTab, setActiveTab] = useState("notes");

  // â"€â"€ Draggable section order (persisted per doctor) â"€â"€
  const [consultationSectionOrder, setConsultationSectionOrder] = useState<
    string[]
  >(DEFAULT_CONSULTATION_SECTION_ORDER);

  // â"€â"€ Tenant-wide accordion layout (admin-configured: enable/disable +
  // default open/close). Best-effort fetch; defaults to all enabled + open. â"€â"€
  const [consultationSectionLayout, setConsultationSectionLayout] = useState<
    Record<string, { enabled: boolean; defaultOpen: boolean; order?: number }>
  >({});

  useEffect(() => {
    let cancelled = false;
    settingsService
      .getConsultationLayoutSettings()
      .then((settings) => {
        if (!cancelled) {
          setConsultationSectionLayout(settings.sections ?? {});
        }
      })
      .catch(() => {
        // No permission / not configured — keep defaults (all enabled + open).
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isConsultationSectionEnabled = useCallback(
    (sectionId: string) =>
      consultationSectionLayout[sectionId]?.enabled !== false,
    [consultationSectionLayout],
  );

  const isConsultationSectionDefaultOpen = useCallback(
    (sectionId: string) =>
      consultationSectionLayout[sectionId]?.defaultOpen !== false,
    [consultationSectionLayout],
  );

  // Clinic-wide default order set by admins on the Consultation Layout page,
  // derived from each section's `order`. Falls back to the canonical order when
  // the setting is missing / not yet loaded.
  const adminSectionOrder = useMemo(
    () =>
      [...DEFAULT_CONSULTATION_SECTION_ORDER].sort((left, right) => {
        const leftOrder =
          consultationSectionLayout[left]?.order ??
          DEFAULT_CONSULTATION_SECTION_ORDER.indexOf(left);
        const rightOrder =
          consultationSectionLayout[right]?.order ??
          DEFAULT_CONSULTATION_SECTION_ORDER.indexOf(right);
        if (leftOrder !== rightOrder) {
          return leftOrder - rightOrder;
        }
        return (
          DEFAULT_CONSULTATION_SECTION_ORDER.indexOf(left) -
          DEFAULT_CONSULTATION_SECTION_ORDER.indexOf(right)
        );
      }),
    [consultationSectionLayout],
  );

  useEffect(() => {
    if (typeof window === "undefined" || !consultation.doctorId) {
      return;
    }
    try {
      const storageKey = getConsultationSectionOrderStorageKey(
        consultation.doctorId,
      );
      const raw = window.localStorage.getItem(storageKey);
      // A doctor's personal drag-drop order (localStorage) wins; otherwise fall
      // back to the clinic-wide admin order.
      setConsultationSectionOrder(
        raw
          ? normalizeConsultationSectionOrder(
              JSON.parse(raw),
              adminSectionOrder,
            )
          : adminSectionOrder,
      );
    } catch {
      // Ignore malformed persisted order and use the admin/base order.
      setConsultationSectionOrder(adminSectionOrder);
    }
  }, [consultation.doctorId, adminSectionOrder]);

  const handleConsultationSectionReorder = useCallback(
    (nextVisibleOrder: string[]) => {
      setConsultationSectionOrder((current) => {
        // The reorder callback only knows about currently visible sections, so
        // splice the new visible order back into the full order while keeping
        // any hidden sections in their existing slots.
        const visible = new Set(nextVisibleOrder);
        let cursor = 0;
        const merged = current.map((id) =>
          visible.has(id) ? nextVisibleOrder[cursor++] : id,
        );

        if (typeof window !== "undefined" && consultation.doctorId) {
          try {
            const storageKey = getConsultationSectionOrderStorageKey(
              consultation.doctorId,
            );
            window.localStorage.setItem(storageKey, JSON.stringify(merged));
          } catch {
            // Ignore storage write failures (e.g. private mode).
          }
        }

        return merged;
      });
    },
    [consultation.doctorId],
  );

  // â"€â"€ Form State â"€â"€
  const [chiefComplaint, setChiefComplaint] = useState(
    consultation.chiefComplaint || "",
  );
  const [persistedChiefComplaint, setPersistedChiefComplaint] = useState(
    consultation.chiefComplaint || "",
  );
  // The doctor's own notes. Never seeded from the appointment's Comments
  // (the booking note): those are a separate note, shown on their own under
  // Chief Complaint (27-10-2026).
  const [clinicalNotes, setClinicalNotes] = useState("");
  const appointmentComments = splitConsultTypeNote(consultation.notes).rest;
  // The doctor's own private note, as bullet points. Loaded per consultation
  // and never mixed into the prescription payload, which the patient can read.
  const [doctorNoteItems, setDoctorNoteItems] = useState<string[]>([""]);
  const [doctorNoteSharedWith, setDoctorNoteSharedWith] = useState<string[]>(
    [],
  );
  // Auto-save starts only from what really loaded: saving an editor that came
  // up empty because the load failed would delete the stored note, or wipe the
  // stored prescription.
  const [isDoctorNoteLoaded, setIsDoctorNoteLoaded] = useState(false);
  const [isPrescriptionLoadOk, setIsPrescriptionLoadOk] = useState(false);
  const [shareableDoctors, setShareableDoctors] = useState<
    Array<{ id: string; name: string }>
  >([]);
  // Persistent patient note (shown as "Observations" in the snapshot).
  const [patientNotes, setPatientNotes] = useState("");
  const [hasLoadedPatientNotes, setHasLoadedPatientNotes] = useState(false);
  const [examination, setExamination] = useState("");
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [allergies, setAllergies] = useState<string[]>([]);
  const [isSavingVitals, setIsSavingVitals] = useState(false);
  const [activeSaveAction, setActiveSaveAction] = useState<
    "draft" | "complete" | null
  >(null);
  const [diagnoses, setDiagnoses] = useState<DiagnosisItem[]>(
    buildDiagnosisItems(consultation.diagnosis),
  );
  const [prescriptions, setPrescriptions] = useState<PrescriptionItem[]>([]);
  const dosingSuggestions = useMedicineDosingSuggestions<PrescriptionItem>({
    appointmentId: consultation.id,
    diagnoses: diagnoses.map((item) => item.description || item.code),
    setRows: setPrescriptions,
  });
  const [labOrderDraft, setLabOrderDraft] =
    useState<ConsultationLabOrderDraft | null>(null);
  // This consultation's orders the lab has reported: shown as they were, not
  // edited — a retest or an extra test goes on a new order.
  const [reportedLabOrders, setReportedLabOrders] = useState<LabOrder[]>([]);
  // The patient's earlier orders, so a test done before shows as a retest.
  const [patientLabOrders, setPatientLabOrders] = useState<LabOrder[]>([]);
  const [linkedProcedures, setLinkedProcedures] = useState<
    ConsultationProcedureDraft[]
  >([]);
  // Procedures advised in this consultation, each with its own instruction.
  // The older names/instructions pair is derived from it for the read-only
  // places on this screen that still show it.
  const [advisedProcedures, setAdvisedProcedures] = useState<
    AdvisedProcedureDraft[]
  >([]);
  const { plannedProcedures, procedureInstructions } = useMemo(
    () => toLegacyProcedureFields(advisedProcedures),
    [advisedProcedures],
  );
  // Advice for the patient — diet, activity, warning signs, when to return.
  // Stored in its own column, so it is searchable and printable rather than
  // buried in the notes blob the way symptoms and allergies still are.
  const [advice, setAdvice] = useState("");
  // Instructions covering the whole prescription — "take everything after food",
  // "complete the full course" — as opposed to the per-medicine instructions on
  // each Rx row. Its own column, printed under the medicine list.
  const [generalInstructions, setGeneralInstructions] = useState("");
  // Prescription templates (18-11-2026): the appointment doctor's and the
  // all-doctors ones, managed in Medical Masters and only selected here.
  const prescriptionTemplates = usePrescriptionTemplates(consultation.id);
  const [appliedTemplateIds, setAppliedTemplateIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [isTemplateSuggestionDismissed, setIsTemplateSuggestionDismissed] =
    useState(false);
  const [patientProcedureNotes, setPatientProcedureNotes] = useState<
    PatientProcedureNote[]
  >([]);
  const [externalPrescriptions, setExternalPrescriptions] = useState<
    PatientPrescriptionDocument[]
  >([]);
  const [isUploadingPrescription, setIsUploadingPrescription] = useState(false);
  // The date the follow-up falls due. Derived from Numbers × Frequency until the
  // doctor picks one by hand, after which their choice stands — recalculating
  // over a deliberate date would be the software arguing with the clinician.
  const [followUpDate, setFollowUpDate] = useState("");
  const [followUpDateTouched, setFollowUpDateTouched] = useState(false);
  // Read by the AI Scribe merge without re-running it on every date change.
  const followUpDateTouchedRef = useRef(followUpDateTouched);
  followUpDateTouchedRef.current = followUpDateTouched;
  const [followUpCount, setFollowUpCount] = useState("");
  const [followUpFrequency, setFollowUpFrequency] = useState<
    AppointmentFollowUpFrequency | ""
  >("");
  const [followUpNotes, setFollowUpNotes] = useState("");
  const [appointmentStatusOverride, setAppointmentStatusOverride] = useState<
    | "scheduled"
    | "checked_in"
    | "in_consultation"
    | "completed"
    | "cancelled"
    | "no_show"
    | null
  >(null);
  const [unpaidStartDialog, setUnpaidStartDialog] = useState<{
    appointmentId: string;
    patientLabel: string;
  } | null>(null);
  const [isSubmittingUnpaidStart, setIsSubmittingUnpaidStart] = useState(false);
  const [isLabOrderPanelOpen, setIsLabOrderPanelOpen] = useState(false);
  const [isLabOrderDataLoading, setIsLabOrderDataLoading] = useState(false);
  const [labTestOptions, setLabTestOptions] = useState<LabTest[]>([]);
  const [isProcedureDataLoading, setIsProcedureDataLoading] = useState(false);
  const [procedureOptions, setProcedureOptions] = useState<
    ConsultationProcedureOption[]
  >([]);
  const [showEducationCanvas, setShowEducationCanvas] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [prescriptionComposerMode, setPrescriptionComposerMode] =
    useState<PrescriptionComposerMode>("ai");
  // Incremented to force-expand the Prescriptions section card when a mode is
  // picked from the panel dropdown, even if the card is collapsed.
  const [prescriptionsOpenSignal, setPrescriptionsOpenSignal] = useState(0);
  const [smartInput, setSmartInput] = useState("");
  const [smartChipIdx, setSmartChipIdx] = useState(0);
  const [medicationDB, setMedicationDB] = useState<
    PharmacyMedicineSuggestion[]
  >([]);
  // Which Rx row's medication field currently owns the suggestion dropdown, and
  // which entry the keyboard is on. Only one row can be open at a time.
  const [rxSuggestionRowId, setRxSuggestionRowId] = useState<string | null>(
    null,
  );
  const [rxSuggestionIdx, setRxSuggestionIdx] = useState(0);
  // What the open row has typed, and the medicines the server found for it.
  // The prefetched catalogue covers the common case instantly; this makes sure a
  // medicine sitting outside that window is still reachable by name.
  const [rxMedicationQuery, setRxMedicationQuery] = useState("");
  // What the search bar under the medicine table has typed. It also drives
  // the server-side catalogue search, so a medicine outside the prefetched
  // page is still found.
  const [rxTableQuery, setRxTableQuery] = useState("");
  const debouncedRxMedicationQuery = useDebouncedValue(rxMedicationQuery);
  const [remoteMedicationMatches, setRemoteMedicationMatches] = useState<
    PharmacyMedicineSuggestion[]
  >([]);
  const [prescriptionDetail, setPrescriptionDetail] =
    useState<AppointmentPrescriptionDetail | null>(null);
  const [isPrescriptionDetailLoading, setIsPrescriptionDetailLoading] =
    useState(true);
  const [isAiRequestPayloadOpen, setIsAiRequestPayloadOpen] = useState(false);
  const [patientSidebarHistory, setPatientSidebarHistory] =
    useState<AppointmentPatientSidebarHistory | null>(null);
  const [isPatientSidebarLoading, setIsPatientSidebarLoading] = useState(true);
  const [patientSidebarError, setPatientSidebarError] = useState<string | null>(
    null,
  );
  const [isFullPatientDataOpen, setIsFullPatientDataOpen] = useState(true);
  const [activePatientJourneySection, setActivePatientJourneySection] =
    useState<PatientJourneySectionId>("prescriptions");
  const [patientJourneyData, setPatientJourneyData] = useState(() =>
    createEmptyPatientJourneyState(),
  );
  const smartInputRef = useRef<HTMLInputElement | null>(null);
  const aiAudioUploadInputRef = useRef<HTMLInputElement | null>(null);
  const prescriptionIdRef = useRef(0);
  const aiSession = useAiPrescriptionSession(consultation.id ?? null);
  const hydrateAiSession = aiSession.hydrate;
  const aiVoiceVisualizer = useVoiceVisualizer({
    shouldHandleBeforeUnload: false,
  });
  const vitalsForm = useForm<SmartVitalsFormValues>({
    resolver: zodResolver(smartVitalsSchema),
    defaultValues: toSmartVitalsFormValues(consultation.vitals),
  });
  const unpaidStartForm = useForm<UnpaidStartReasonFormValues>({
    resolver: zodResolver(unpaidStartReasonFormSchema),
    defaultValues: {
      reasonOption: "",
      reasonOther: "",
    },
  });
  const unpaidStartReasonOption = useWatch({
    control: unpaidStartForm.control,
    name: "reasonOption",
  });
  const canBypassUnpaidConsultationGate = useMemo(
    () =>
      !permissionsLoading &&
      canOverrideUnpaidConsultationStart(permissionSlugs),
    [permissionSlugs, permissionsLoading],
  );
  useEffect(() => {
    vitalsForm.reset(toSmartVitalsFormValues(consultation.vitals));
    setChiefComplaint(consultation.chiefComplaint || "");
    setPersistedChiefComplaint(consultation.chiefComplaint || "");
    setSymptoms([]);
    setAllergies([]);
    setAppointmentStatusOverride(null);
    setUnpaidStartDialog(null);
    unpaidStartForm.reset({
      reasonOption: "",
      reasonOther: "",
    });
  }, [
    consultation.chiefComplaint,
    consultation.id,
    consultation.vitals,
    unpaidStartForm,
    vitalsForm,
  ]);

  // Load the note and the colleagues it could be shared with. The API returns
  // null unless the caller is the author or someone the author named, so an
  // empty editor here means "you have no note", never "someone else's note".
  useEffect(() => {
    let active = true;

    void appointmentsService
      .getAppointmentDoctorNote(consultation.id)
      .then((note) => {
        if (!active) {
          return;
        }
        setDoctorNoteItems(note?.items?.length ? note.items : [""]);
        setDoctorNoteSharedWith(note?.sharedWithUserIds ?? []);
        setIsDoctorNoteLoaded(true);
      })
      .catch(() => {
        if (active) {
          setDoctorNoteItems([""]);
          setDoctorNoteSharedWith([]);
        }
      });

    void appointmentsService
      .getAppointmentDoctors()
      .then((doctors) => {
        if (active) {
          setShareableDoctors(
            doctors.map((doctor) => ({
              id: doctor.id,
              name: doctor.fullName || "Doctor",
            })),
          );
        }
      })
      .catch(() => {
        if (active) {
          setShareableDoctors([]);
        }
      });

    return () => {
      active = false;
    };
  }, [consultation.id]);

  // "2" + "weekly" means two weeks from today — the number is the distance to
  // the next visit, not a count of visits.
  useEffect(() => {
    if (followUpDateTouched) {
      return;
    }
    const next = calculateFollowUpDate(
      todayDateKey(),
      followUpCount,
      followUpFrequency as FollowUpFrequency | "",
    );
    setFollowUpDate(next ?? "");
  }, [followUpCount, followUpDateTouched, followUpFrequency]);

  // The doctor's availability on the follow-up date is checked as soon as the
  // date is set - picked by hand or worked out from Numbers x Frequency - by
  // the rule saving applies, so a day the doctor does not sit is flagged beside
  // the field instead of failing the save once the whole EMR is filled in.
  const [followUpDateError, setFollowUpDateError] = useState<string | null>(
    null,
  );
  // A date the API has already booked the follow-up on needs no second look,
  // and that booking would count against its own slot.
  const savedFollowUpDate = prescriptionDetail?.followUpDate ?? null;
  const savedFollowUpTime = prescriptionDetail?.followUpTime ?? null;
  useEffect(() => {
    setFollowUpDateError(null);
    if (
      !followUpDate ||
      followUpDate < todayDateKey() ||
      followUpDate === savedFollowUpDate ||
      !consultation.branchId
    ) {
      return;
    }
    let active = true;
    appointmentsService
      .getAvailability({
        doctorId: consultation.doctorId,
        branchId: consultation.branchId,
        appointmentDate: followUpDate,
        visitType: consultation.apiVisitType,
      })
      .then((availability) => {
        if (active) {
          setFollowUpDateError(
            followUpAvailabilityError(availability.slots, savedFollowUpTime),
          );
        }
      })
      .catch(() => {
        // Not knowing is not the same as unavailable; saving still checks.
      });
    return () => {
      active = false;
    };
  }, [
    consultation.apiVisitType,
    consultation.branchId,
    consultation.doctorId,
    followUpDate,
    savedFollowUpDate,
    savedFollowUpTime,
  ]);

  const applyPrescriptionDetail = useCallback(
    (detail: AppointmentPrescriptionDetail) => {
      setPrescriptionDetail(detail);

      const hydratedState =
        mapPrescriptionDetailToStartConsultationState(detail);
      setDiagnoses(hydratedState.diagnosis);
      setPrescriptions(hydratedState.prescriptions);
      setClinicalNotes(hydratedState.clinicalNotes);
      setExamination(hydratedState.examination);
      setSymptoms(hydratedState.symptoms);
      setAllergies(hydratedState.allergies);
      setAdvisedProcedures(hydratedState.advisedProcedures);
      setAdvice(hydratedState.advice);
      setGeneralInstructions(hydratedState.generalInstructions);
      setFollowUpCount(hydratedState.followUpCount);
      setFollowUpFrequency(hydratedState.followUpFrequency);
      // A saved date stands as recorded. Marking it "touched" stops the
      // calculation from overwriting a date the doctor chose last time.
      setFollowUpDate(hydratedState.followUpDate);
      setFollowUpDateTouched(Boolean(hydratedState.followUpDate));
      setFollowUpNotes(hydratedState.followUpNotes);
      setPrescriptionComposerMode("ai");

      if (hydratedState.aiState) {
        hydrateAiSession({
          aiState: hydratedState.aiState,
        });
      }
    },
    [hydrateAiSession],
  );

  useEffect(() => {
    let active = true;
    setIsPrescriptionDetailLoading(true);

    const loadPrescriptionDetail = async () => {
      try {
        const detail = await appointmentsService.getAppointmentPrescription(
          consultation.id,
        );

        if (!active) {
          return;
        }

        applyPrescriptionDetail(detail);
        setIsPrescriptionLoadOk(true);
      } catch {
        if (!active) {
          return;
        }

        setPrescriptionDetail(null);
      } finally {
        if (active) {
          setIsPrescriptionDetailLoading(false);
        }
      }
    };

    void loadPrescriptionDetail();

    return () => {
      active = false;
    };
  }, [applyPrescriptionDetail, consultation.id]);

  // Load the patient's doctor-written procedure notes (this + earlier visits)
  // so they show in the Procedures tab for anyone opening the patient — the
  // Therapy team included.
  useEffect(() => {
    if (!canUseProcedures) {
      return;
    }

    let active = true;
    void appointmentsService
      .getPatientProcedureNotes(consultation.id)
      .then((notes) => {
        if (active) {
          setPatientProcedureNotes(notes);
        }
      })
      .catch(() => {
        if (active) {
          setPatientProcedureNotes([]);
        }
      });

    return () => {
      active = false;
    };
  }, [canUseProcedures, consultation.id]);

  // This consultation as it stands on screen, for the Full Patient Data
  // tabs' "This visit" (27-10-2026).
  const currentVisitNote = useMemo(
    () => ({
      chiefComplaint,
      followUpNotes,
      clinicalNotes,
      examination,
      generalInstructions,
      doctorNote: doctorNoteItems,
      appointmentNotes: null,
    }),
    [
      chiefComplaint,
      followUpNotes,
      clinicalNotes,
      examination,
      generalInstructions,
      doctorNoteItems,
    ],
  );
  const thisVisitSummary = useMemo(
    () => ({
      symptoms: symptoms.map((symptom) => symptom.trim()).filter(Boolean),
      diagnoses: diagnoses
        .map((diagnosis) =>
          [diagnosis.description, diagnosis.code ? `(${diagnosis.code})` : ""]
            .filter(Boolean)
            .join(" ")
            .trim(),
        )
        .filter(Boolean),
      medications: prescriptions
        .filter((item) => item.medication.trim())
        .map((item) => ({
          name: item.medication.trim(),
          schedule: [item.dosage, item.frequency, item.duration]
            .map((value) => value?.trim())
            .filter((value): value is string => Boolean(value)),
        })),
      labTests: (labOrderDraft?.tests ?? [])
        .map((test) => test.testName?.trim())
        .filter((name): name is string => Boolean(name)),
      procedures: plannedProcedures,
    }),
    [symptoms, diagnoses, prescriptions, labOrderDraft, plannedProcedures],
  );

  // Past visits only: a consultation booked for a later date is not shown
  // in Procedures (27-10-2026).
  // The uploads that belong to this consultation; the patient's others are
  // history, shown only in Full Patient Data (27-10-2026).
  const thisVisitExternalPrescriptions = useMemo(
    () =>
      externalPrescriptions.filter(
        (document) => document.appointmentId === consultation.id,
      ),
    [externalPrescriptions, consultation.id],
  );

  const earlierProcedureNotes = useMemo(
    () =>
      patientProcedureNotes.filter(
        (note) =>
          note.appointmentId !== consultation.id &&
          isOnOrBeforeToday(note.consultationDate) &&
          (note.plannedProcedures.length > 0 ||
            Boolean(note.procedureInstructions?.trim())),
      ),
    [patientProcedureNotes, consultation.id],
  );

  // Prescriptions the patient brought from outside, uploaded by the doctor.
  useEffect(() => {
    if (!consultation.patientId) {
      return;
    }

    let active = true;
    void listExternalPrescriptions(consultation.patientId)
      .then((documents) => {
        if (active) {
          setExternalPrescriptions(documents);
        }
      })
      .catch(() => {
        if (active) {
          setExternalPrescriptions([]);
        }
      });

    return () => {
      active = false;
    };
  }, [consultation.patientId]);

  const handleUploadPrescription = async (file: File | null) => {
    if (!file || isUploadingPrescription) {
      return;
    }

    setIsUploadingPrescription(true);
    const toastId = toast.loading("Uploading prescription...");
    try {
      const uploaded = await uploadExternalPrescription(
        consultation.patientId,
        consultation.id,
        file,
      );
      setExternalPrescriptions((current) => [uploaded, ...current]);
      toast.success("Prescription uploaded", { id: toastId });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to upload prescription",
        { id: toastId },
      );
    } finally {
      setIsUploadingPrescription(false);
    }
  };

  useEffect(() => {
    let active = true;

    const loadPatientSidebarHistory = async () => {
      setIsPatientSidebarLoading(true);
      setPatientSidebarError(null);

      try {
        const history =
          await appointmentsService.getConsultationPatientSidebarHistory(
            consultation.id,
          );

        if (!active) {
          return;
        }

        setPatientSidebarHistory(history);
      } catch (error) {
        if (!active) {
          return;
        }

        setPatientSidebarHistory(null);
        setPatientSidebarError(
          error instanceof Error
            ? error.message
            : "Unable to load patient history.",
        );
      } finally {
        if (active) {
          setIsPatientSidebarLoading(false);
        }
      }
    };

    void loadPatientSidebarHistory();

    return () => {
      active = false;
    };
  }, [consultation.date, consultation.id]);

  useEffect(() => {
    let active = true;

    const loadLabOrderData = async () => {
      if (!canUseLabOrders) {
        setIsLabOrderDataLoading(false);
        setIsLabOrderPanelOpen(false);
        setLabOrderDraft(null);
        setLabTestOptions([]);
        return;
      }

      setIsLabOrderDataLoading(true);

      const [testsResult, ordersResult, historyResult] = await Promise.allSettled([
        labService.listTests({ limit: 200 }),
        labService.listOrders({ consultationId: consultation.id, limit: 20 }),
        labService.listOrders({ patientId: consultation.patientId, limit: 100 }),
      ]);

      if (!active) {
        return;
      }

      setLabTestOptions(
        testsResult.status === "fulfilled"
          ? testsResult.value.data.filter((test) => test.isActive)
          : [],
      );

      if (ordersResult.status === "fulfilled") {
        const { open, reported } = splitConsultationLabOrders(
          ordersResult.value.data,
        );
        setLabOrderDraft(open ? mapLabOrderToConsultationDraft(open) : null);
        setReportedLabOrders(reported);
      } else {
        setLabOrderDraft(null);
        setReportedLabOrders([]);
      }
      setPatientLabOrders(
        historyResult.status === "fulfilled" ? historyResult.value.data : [],
      );

      setIsLabOrderDataLoading(false);
    };

    void loadLabOrderData();

    return () => {
      active = false;
    };
  }, [canUseLabOrders, consultation.id, consultation.patientId]);

  // Each test's last run for this patient, the order being edited left out.
  const previousLabTests = useMemo(
    // Only orders up to this consultation's date: on an older visit a later
    // visit's test is not its "previous" one (27-10-2026).
    () =>
      buildPreviousLabTests(
        patientLabOrders,
        labOrderDraft?.labOrderId,
        consultation.date,
      ),
    [labOrderDraft?.labOrderId, patientLabOrders],
  );

  useEffect(() => {
    let active = true;

    const loadProcedureData = async () => {
      if (!canUseProcedures) {
        setIsProcedureDataLoading(false);
        setLinkedProcedures([]);
        setProcedureOptions([]);
        return;
      }

      setIsProcedureDataLoading(true);

      // What advising needs: the catalogue to pick from, and this visit's
      // already-scheduled cases, shown read-only.
      const [linkedProceduresResult, proceduresResult] =
        await Promise.allSettled([
          appointmentsService.getAppointmentProcedures(consultation.id),
          procedureCatalogService.listProcedures(
            { status: "Active" },
            { page: 1, pageSize: 100 },
          ),
        ]);

      if (!active) {
        return;
      }

      setLinkedProcedures(
        linkedProceduresResult.status === "fulfilled"
          ? linkedProceduresResult.value.map(mapLinkedProcedureToDraft)
          : [],
      );

      setProcedureOptions(
        proceduresResult.status === "fulfilled"
          ? proceduresResult.value.data.map((item) => ({
              id: item.id,
              name: item.name,
              code: item.code,
              departmentId: item.departmentId,
              departmentName: item.departmentName,
              totalCost: item.totalCost,
            }))
          : [],
      );

      setIsProcedureDataLoading(false);
    };

    void loadProcedureData();

    return () => {
      active = false;
    };
  }, [canUseProcedures, consultation.id]);

  const procedurePackageChipLabel = useMemo(
    () =>
      linkedProcedures.find(
        (item) => item.bookingType === "package" && item.packageName,
      )?.packageName ?? null,
    [linkedProcedures],
  );

  useEffect(() => {
    if (!procedurePackageChipLabel) {
      return;
    }

    const normalizedChiefComplaint = chiefComplaint.trim().toLowerCase();
    if (
      normalizedChiefComplaint &&
      normalizedChiefComplaint ===
        procedurePackageChipLabel.trim().toLowerCase()
    ) {
      setChiefComplaint("");
      setPersistedChiefComplaint("");
    }
  }, [chiefComplaint, procedurePackageChipLabel]);

  useEffect(() => {
    const aiState = aiSession.processedAiState;
    if (!aiState?.reportPayload) {
      return;
    }

    const draft = extractStartConsultationDraftFromAiState(aiState);

    if (draft.chiefComplaint) {
      setChiefComplaint((current) =>
        current.trim() ? current : draft.chiefComplaint,
      );
    }

    if (draft.clinicalNotes) {
      setClinicalNotes((current) =>
        current.trim() ? current : draft.clinicalNotes,
      );
    }

    if (draft.symptoms.length > 0) {
      setSymptoms((current) => [
        ...current,
        ...draft.symptoms.filter(
          (item) =>
            !current.some(
              (existing) => existing.toLowerCase() === item.toLowerCase(),
            ),
        ),
      ]);
    }

    if (draft.allergies.length > 0) {
      setAllergies((current) => [
        ...current,
        ...draft.allergies.filter(
          (item) =>
            !current.some(
              (existing) => existing.toLowerCase() === item.toLowerCase(),
            ),
        ),
      ]);
    }

    if (draft.diagnosis.length > 0) {
      setDiagnoses((current) => {
        const existingKeys = new Set(
          current.map((item) =>
            `${item.code || item.description}`.trim().toLowerCase(),
          ),
        );
        const next = draft.diagnosis
          .filter(
            (item) =>
              !existingKeys.has(
                `${item.code || item.description}`.trim().toLowerCase(),
              ),
          )
          .map((item, index) => ({
            id: `ai-diag-${Date.now()}-${index}`,
            code: item.code,
            description: item.description,
            type: item.type || (current.length === 0 ? "Primary" : "Secondary"),
          }));
        return [...current, ...next];
      });
    }

    if (draft.followUpNotes) {
      setFollowUpNotes((current) =>
        current.trim() ? current : draft.followUpNotes,
      );
    }

    if (canUseLabOrders && draft.labOrders.length > 0) {
      setLabOrderDraft((current) => {
        if (current?.tests.length) {
          return current;
        }

        const normalizedRequested = draft.labOrders.map((item) =>
          item.trim().toLowerCase(),
        );
        const matchedTests = labTestOptions
          .filter((test) =>
            normalizedRequested.some(
              (requested) =>
                test.name.toLowerCase() === requested ||
                test.shortName?.toLowerCase() === requested,
            ),
          )
          .map((test) => ({
            testId: test.id,
            testName: test.name,
            shortName: test.shortName,
            price: Number(test.price ?? 0),
            sampleType: test.sampleType,
            fastingRequired: test.fastingRequired,
          }));

        if (matchedTests.length === 0) {
          return current;
        }

        return {
          ...(current ?? createEmptyConsultationLabOrderDraft()),
          tests: matchedTests,
        };
      });
    }

    if (canUseProcedures && draft.procedures.length > 0) {
      // AI-detected procedures join the advised list: matched to the
      // catalogue by name or code where possible, kept by name otherwise.
      setAdvisedProcedures((current) => {
        const seen = new Set(
          current.map((item) => item.procedureId ?? item.name.toLowerCase()),
        );
        const additions: AdvisedProcedureDraft[] = [];
        for (const raw of draft.procedures) {
          const requested = raw.trim();
          if (!requested) continue;
          const match = procedureOptions.find(
            (procedure) =>
              procedure.name.toLowerCase() === requested.toLowerCase() ||
              procedure.code?.toLowerCase() === requested.toLowerCase(),
          );
          const key = match?.id ?? requested.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          additions.push({
            procedureId: match?.id ?? null,
            name: match?.name ?? requested,
            instruction: "",
            date: "",
          });
        }
        return additions.length > 0 ? [...current, ...additions] : current;
      });
    }

    /*
     * Everything else the conversation touched (16-10-2026). Each field is
     * filled only where the doctor has not written anything yet, because this
     * also runs when a saved AI state is restored on reload.
     */
    if (draft.history) {
      setClinicalNotes((current) =>
        current.includes(draft.history)
          ? current
          : [current.trim(), `History: ${draft.history}`]
              .filter(Boolean)
              .join("\n"),
      );
    }
    if (draft.examination) {
      setExamination((current) =>
        current.trim() ? current : draft.examination,
      );
    }
    if (draft.advice) {
      setAdvice((current) => (current.trim() ? current : draft.advice));
    }
    if (draft.generalInstructions) {
      setGeneralInstructions((current) =>
        current.trim() ? current : draft.generalInstructions,
      );
    }
    // Marked touched, or the default-date effect would replace it.
    if (draft.followUpDate && !followUpDateTouchedRef.current) {
      setFollowUpDate(draft.followUpDate);
      setFollowUpDateTouched(true);
    }
    if (draft.followUpCount) {
      setFollowUpCount((current) => current || draft.followUpCount);
    }
    if (draft.followUpFrequency) {
      setFollowUpFrequency(
        (current) =>
          current ||
          (draft.followUpFrequency as AppointmentFollowUpFrequency),
      );
    }
    // Vitals as spoken, into the boxes that are still empty.
    for (const [key, value] of Object.entries(draft.vitals) as Array<
      [keyof typeof draft.vitals, string]
    >) {
      if (value && !String(vitalsForm.getValues(key) ?? "").trim()) {
        vitalsForm.setValue(key, value, { shouldDirty: true });
      }
    }
  }, [
    activeBranch?.id,
    activeBranch?.name,
    aiSession.processedAiState,
    canUseLabOrders,
    canUseProcedures,
    isDoctorUser,
    consultation.doctorId,
    consultation.doctorName,
    labTestOptions,
    procedureOptions,
    vitalsForm,
  ]);

  // â"€â"€ Diagnosis search â"€â"€

  const [diagSearch, setDiagSearch] = useState("");
  const debouncedDiagSearch = useDebouncedValue(diagSearch);
  const [showDiagSuggestions, setShowDiagSuggestions] = useState(false);
  const [diagnosisSuggestions, setDiagnosisSuggestions] = useState<
    Array<{ code: string; description: string }>
  >([]);
  const [isDiagnosisSuggestionsLoading, setIsDiagnosisSuggestionsLoading] =
    useState(false);
  const filteredIcdCodes = useMemo(
    () =>
      getDiagnosisSuggestions(
        diagnosisSuggestions,
        diagSearch,
        diagnoses.map((item) => ({
          code: item.code,
          description: item.description,
        })),
      ),
    [diagSearch, diagnosisSuggestions, diagnoses],
  );
  const chiefComplaintEntries = useMemo(
    () =>
      chiefComplaint
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    [chiefComplaint],
  );
  const chiefComplaintLookupQuery = useMemo(
    () => chiefComplaint.split(",").pop()?.trim() ?? "",
    [chiefComplaint],
  );
  const debouncedChiefComplaintQuery = useDebouncedValue(
    chiefComplaintLookupQuery,
  );
  const [showChiefComplaintSuggestions, setShowChiefComplaintSuggestions] =
    useState(false);
  const [chiefComplaintSuggestions, setChiefComplaintSuggestions] = useState<
    NamedMedicalMasterSuggestion[]
  >([]);
  const [
    isChiefComplaintSuggestionsLoading,
    setIsChiefComplaintSuggestionsLoading,
  ] = useState(false);
  const filteredChiefComplaintSuggestions = useMemo(
    () =>
      getNamedMedicalMasterSuggestions(
        chiefComplaintSuggestions,
        chiefComplaintLookupQuery,
        chiefComplaintEntries,
      ),
    [
      chiefComplaintEntries,
      chiefComplaintLookupQuery,
      chiefComplaintSuggestions,
    ],
  );
  const [symptomSearch, setSymptomSearch] = useState("");
  const debouncedSymptomSearch = useDebouncedValue(symptomSearch);
  const [showSymptomSuggestions, setShowSymptomSuggestions] = useState(false);
  const [symptomSuggestions, setSymptomSuggestions] = useState<
    NamedMedicalMasterSuggestion[]
  >([]);
  const [isSymptomSuggestionsLoading, setIsSymptomSuggestionsLoading] =
    useState(false);
  const filteredSymptomSuggestions = useMemo(
    () =>
      getNamedMedicalMasterSuggestions(
        symptomSuggestions,
        symptomSearch,
        // By name: a stored symptom also carries its location and duration.
        symptoms.map(symptomName),
      ),
    [symptomSearch, symptomSuggestions, symptoms],
  );
  const [allergySearch, setAllergySearch] = useState("");
  const debouncedAllergySearch = useDebouncedValue(allergySearch);
  const [showAllergySuggestions, setShowAllergySuggestions] = useState(false);
  const [allergySuggestions, setAllergySuggestions] = useState<
    NamedMedicalMasterSuggestion[]
  >([]);
  const [isAllergySuggestionsLoading, setIsAllergySuggestionsLoading] =
    useState(false);
  const filteredAllergySuggestions = useMemo(
    () =>
      getNamedMedicalMasterSuggestions(
        allergySuggestions,
        allergySearch,
        allergies,
      ),
    [allergies, allergySearch, allergySuggestions],
  );

  useEffect(() => {
    let active = true;

    const loadDiagnosisSuggestions = async () => {
      try {
        setIsDiagnosisSuggestionsLoading(true);
        const items = await medicalMastersService.lookupDiagnoses({
          search: debouncedDiagSearch,
          limit: debouncedDiagSearch.trim() ? 12 : 8,
        });
        if (!active) {
          return;
        }
        setDiagnosisSuggestions(
          items.map((item) => ({
            code: item.code,
            description: item.description,
            category: item.category ?? null,
            severeByDefinition: item.severeByDefinition ?? false,
          })),
        );
      } catch {
        if (!active) {
          return;
        }
        setDiagnosisSuggestions([]);
      } finally {
        if (active) {
          setIsDiagnosisSuggestionsLoading(false);
        }
      }
    };

    if (!showDiagSuggestions && !debouncedDiagSearch.trim()) {
      setDiagnosisSuggestions([]);
      return () => {
        active = false;
      };
    }

    void loadDiagnosisSuggestions();

    return () => {
      active = false;
    };
  }, [debouncedDiagSearch, showDiagSuggestions]);

  useEffect(() => {
    let active = true;

    const loadChiefComplaintSuggestions = async () => {
      try {
        setIsChiefComplaintSuggestionsLoading(true);
        const items = await medicalMastersService.lookupNamedMaster(
          "chief-complaints",
          {
            search: debouncedChiefComplaintQuery,
            limit: debouncedChiefComplaintQuery.trim() ? 12 : 8,
          },
        );
        if (!active) {
          return;
        }
        setChiefComplaintSuggestions(items);
      } catch {
        if (!active) {
          return;
        }
        setChiefComplaintSuggestions([]);
      } finally {
        if (active) {
          setIsChiefComplaintSuggestionsLoading(false);
        }
      }
    };

    if (
      !showChiefComplaintSuggestions &&
      !debouncedChiefComplaintQuery.trim()
    ) {
      setChiefComplaintSuggestions([]);
      return () => {
        active = false;
      };
    }

    void loadChiefComplaintSuggestions();

    return () => {
      active = false;
    };
  }, [debouncedChiefComplaintQuery, showChiefComplaintSuggestions]);

  useEffect(() => {
    let active = true;

    const loadSymptomSuggestions = async () => {
      try {
        setIsSymptomSuggestionsLoading(true);
        const items = await medicalMastersService.lookupNamedMaster(
          "symptoms",
          {
            search: debouncedSymptomSearch,
            limit: debouncedSymptomSearch.trim() ? 12 : 8,
          },
        );
        if (!active) {
          return;
        }
        setSymptomSuggestions(items);
      } catch {
        if (!active) {
          return;
        }
        setSymptomSuggestions([]);
      } finally {
        if (active) {
          setIsSymptomSuggestionsLoading(false);
        }
      }
    };

    if (!showSymptomSuggestions && !debouncedSymptomSearch.trim()) {
      setSymptomSuggestions([]);
      return () => {
        active = false;
      };
    }

    void loadSymptomSuggestions();

    return () => {
      active = false;
    };
  }, [debouncedSymptomSearch, showSymptomSuggestions]);

  useEffect(() => {
    let active = true;

    const loadAllergySuggestions = async () => {
      try {
        setIsAllergySuggestionsLoading(true);
        const items = await medicalMastersService.lookupNamedMaster(
          "allergies",
          {
            search: debouncedAllergySearch,
            limit: debouncedAllergySearch.trim() ? 12 : 8,
          },
        );
        if (!active) {
          return;
        }
        setAllergySuggestions(items);
      } catch {
        if (!active) {
          return;
        }
        setAllergySuggestions([]);
      } finally {
        if (active) {
          setIsAllergySuggestionsLoading(false);
        }
      }
    };

    if (!showAllergySuggestions && !debouncedAllergySearch.trim()) {
      setAllergySuggestions([]);
      return () => {
        active = false;
      };
    }

    void loadAllergySuggestions();

    return () => {
      active = false;
    };
  }, [debouncedAllergySearch, showAllergySuggestions]);

  useEffect(() => {
    let active = true;

    const loadMedicines = async () => {
      try {
        const medicines = await pharmacyService.listMedicineSuggestions({
          limit: 500,
        });
        if (!active) {
          return;
        }
        setMedicationDB(medicines.filter((item) => item.isActive));
      } catch {
        if (!active) {
          return;
        }
        setMedicationDB([]);
      }
    };

    void loadMedicines();

    return () => {
      active = false;
    };
  }, []);

  // Search the pharmacy for whatever the open Rx row has typed, so a medicine
  // outside the prefetched catalogue can still be found by name, generic, code
  // or strength. Results are merged with the local matches, never replace them.
  useEffect(() => {
    const term = debouncedRxMedicationQuery.trim();
    if (term.length < 2) {
      setRemoteMedicationMatches([]);
      return;
    }

    let active = true;
    const searchMedicines = async () => {
      try {
        const medicines = await pharmacyService.listMedicineSuggestions({
          search: term,
          limit: 100,
        });
        if (active) {
          setRemoteMedicationMatches(medicines.filter((item) => item.isActive));
        }
      } catch {
        // A failed lookup just leaves the locally-matched list in place.
        if (active) {
          setRemoteMedicationMatches([]);
        }
      }
    };

    void searchMedicines();

    return () => {
      active = false;
    };
  }, [debouncedRxMedicationQuery]);

  // â"€â"€ Handlers â"€â"€
  const addDiagnosis = (
    code: string,
    description: string,
    grading?: { category?: string | null; severeByDefinition?: boolean },
  ) => {
    // Compared on code + description: several distinct masters share one ICD
    // code, and matching on the code alone rejected the second of them.
    const key = diagnosisKey({ code, description });
    if (diagnoses.some((d) => diagnosisKey(d) === key)) {
      toast.error("Diagnosis already added");
      return;
    }
    setDiagnoses((prev) => [
      ...prev,
      {
        id: `diag-${Date.now()}`,
        code,
        description,
        type: prev.length === 0 ? "Primary" : "Secondary",
        category: grading?.category ?? null,
        severeByDefinition: grading?.severeByDefinition ?? false,
      },
    ]);
    setDiagSearch("");
    setShowDiagSuggestions(false);
  };

  const removeDiagnosis = (id: string) => {
    setDiagnoses((prev) => prev.filter((d) => d.id !== id));
  };

  const addChiefComplaintSuggestion = (value: string) => {
    const nextValue = appendCommaSeparatedUniqueValue(chiefComplaint, value);
    setChiefComplaint(nextValue);
    setShowChiefComplaintSuggestions(false);
  };

  const addSymptom = (value: string) => {
    const normalizedValue = value.trim();
    if (!normalizedValue) {
      return;
    }

    if (
      symptoms.some(
        (item) =>
          symptomName(item).toLowerCase() === normalizedValue.toLowerCase(),
      )
    ) {
      toast.error("Symptom already added");
      return;
    }

    setSymptoms((prev) => [...prev, normalizedValue]);
    setSymptomSearch("");
    setShowSymptomSuggestions(false);
  };

  const addAllergy = (value: string) => {
    const normalizedValue = value.trim();
    if (!normalizedValue) {
      return;
    }

    if (
      allergies.some(
        (item) => item.toLowerCase() === normalizedValue.toLowerCase(),
      )
    ) {
      toast.error("Allergy already added");
      return;
    }

    setAllergies((prev) => [...prev, normalizedValue]);
    setAllergySearch("");
    setShowAllergySuggestions(false);
  };

  const removeAllergy = (value: string) => {
    setAllergies((prev) => prev.filter((item) => item !== value));
  };

  const updatePrescription = (
    id: string,
    field: keyof PrescriptionItem,
    value: string,
  ) => {
    setPrescriptions((prev) =>
      prev.map((rx) =>
        rx.id === id
          ? {
              ...rx,
              [field]: value,
              // A hand-edited name no longer is the medicine picked earlier.
              ...(field === "medication" ? { medicineId: undefined } : {}),
            }
          : rx,
      ),
    );
  };

  const removePrescription = (id: string) => {
    setPrescriptions((prev) => prev.filter((rx) => rx.id !== id));
    dosingSuggestions.forget(id);
  };

  // The medicine table: a row is appended from the search bar under it, from
  // the catalogue when picked there, or by name when the catalogue has none.
  const appendManualRow = (fields: Partial<PrescriptionItem>): string => {
    // Made here, not in the updater, so the caller can fill the new row.
    const id = `rx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setPrescriptions((prev) => [
      ...prev,
      {
        id,
        medication: "",
        dosage: "",
        frequency: "",
        duration: "",
        instructions: "",
        timing: "",
        startFrom: "",
        source: "manual",
        ...fields,
      },
    ]);
    return id;
  };

  const changeRxTableQuery = (value: string) => {
    setRxTableQuery(value);
    setRxMedicationQuery(value);
    setRxSuggestionRowId(null);
  };

  const rxCatalogue = useMemo(
    () => mergeMedicineCatalogues(medicationDB, remoteMedicationMatches),
    [medicationDB, remoteMedicationMatches],
  );
  const rxTableSuggestions = useMemo(
    () => filterMedicationSuggestions(rxCatalogue, rxTableQuery),
    [rxCatalogue, rxTableQuery],
  );

  /** The catalogue entry a row names, for the generic and form it shows. */
  const findRowMedicine = (
    row: PrescriptionTableRow,
  ): PrescriptionTableMedicine | null => {
    if (row.medicineId) {
      const byId = rxCatalogue.find((item) => item.id === row.medicineId);
      if (byId) return byId;
    }
    const name = row.medication.trim().toLowerCase();
    return name
      ? (rxCatalogue.find((item) => item.name.toLowerCase() === name) ?? null)
      : null;
  };

  const closeRxSuggestions = () => {
    setRxSuggestionRowId(null);
    setRxSuggestionIdx(0);
  };

  // Picking a suggestion fills the brand name and, only when the doctor has not
  // already typed them, the strength and frequency the catalogue carries - an
  // edit the doctor made by hand is never overwritten.
  const applyRxMedicationSuggestion = (
    id: string,
    medicine: PharmacyMedicineSuggestion,
  ) => {
    setPrescriptions((prev) =>
      prev.map((rx) =>
        rx.id === id
          ? {
              ...rx,
              medication: medicine.name,
              medicineId: medicine.id,
              dosage: rx.dosage.trim()
                ? rx.dosage
                : (medicine.strengths[0] ?? medicine.strength ?? ""),
              frequency: rx.frequency || medicine.defaultFreq || "OD",
            }
          : rx,
      ),
    );
    closeRxSuggestions();
  };

  // A prescription belongs to the MANUAL group (source "manual", or legacy items
  // with no source) or the AI/SMART group. Shared by the filters and reorder.
  const isManualRx = (rx: PrescriptionItem) =>
    (rx.source ?? "manual") === "manual";
  const isAiSmartRx = (rx: PrescriptionItem) =>
    rx.source === "ai" || rx.source === "smart";

  // Move a prescription up/down WITHIN its group (manual or AI/Smart), preserving
  // the relative positions of the other group's items in the shared array.
  const movePrescriptionInGroup = (
    id: string,
    direction: "up" | "down",
    belongsToGroup: (rx: PrescriptionItem) => boolean,
  ) => {
    setPrescriptions((prev) => {
      const groupIndices = prev
        .map((rx, index) => (belongsToGroup(rx) ? index : -1))
        .filter((index) => index >= 0);
      const currentArrayIndex = prev.findIndex((rx) => rx.id === id);
      if (currentArrayIndex < 0) {
        return prev;
      }
      const currentGroupPos = groupIndices.indexOf(currentArrayIndex);
      const targetGroupPos =
        direction === "up" ? currentGroupPos - 1 : currentGroupPos + 1;
      if (targetGroupPos < 0 || targetGroupPos >= groupIndices.length) {
        return prev;
      }
      const targetArrayIndex = groupIndices[targetGroupPos];
      const next = [...prev];
      [next[currentArrayIndex], next[targetArrayIndex]] = [
        next[targetArrayIndex],
        next[currentArrayIndex],
      ];
      return next;
    });
  };

  // Drag-and-drop reorder within a group. `nextGroupOrder` is the reordered group
  // list from framer-motion; drop those items back into that group's "slots" in
  // the shared `prescriptions` array, leaving the other group's items in place.
  const reorderPrescriptionsInGroup = (
    nextGroupOrder: PrescriptionItem[],
    belongsToGroup: (rx: PrescriptionItem) => boolean,
  ) => {
    setPrescriptions((prev) => {
      const queue = [...nextGroupOrder];
      return prev.map((rx) => (belongsToGroup(rx) ? (queue.shift() ?? rx) : rx));
    });
  };

  const normalizeFrequencyCode = (value: string) => {
    const normalized = value.trim().toUpperCase();
    if (!normalized) {
      return "";
    }
    if (freqMap[normalized]) {
      return normalized;
    }
    const matched = Object.entries(freqMap).find(
      ([, label]) => label.toLowerCase() === value.trim().toLowerCase(),
    );
    return matched?.[0] || normalized;
  };

  const smartCtx = useMemo(
    () => detectSmartContext(smartInput, medicationDB),
    [smartInput, medicationDB],
  );

  const smartChips = useMemo(() => {
    const { context, currentToken, medicine } = smartCtx;
    const query = currentToken.toLowerCase().trim();

    if (context === "medication") {
      if (!query) {
        return [];
      }
      return medicationDB
        .filter(
          (item) =>
            item.name.toLowerCase().startsWith(query) ||
            item.name.toLowerCase().includes(query),
        )
        .slice(0, 8)
        .map((item) => item.name);
    }

    if (context === "strength") {
      const strengths = medicine?.strengths || [];
      if (!query) {
        return strengths;
      }
      return strengths.filter(
        (item) =>
          item.toLowerCase().startsWith(query) ||
          item.toLowerCase().includes(query),
      );
    }

    if (context === "frequency") {
      const values = Object.keys(freqMap);
      if (!query) {
        return values.slice(0, 8);
      }
      return values.filter(
        (item) =>
          item.toLowerCase().startsWith(query) ||
          freqMap[item].toLowerCase().includes(query),
      );
    }

    if (context === "duration") {
      const durations = [
        "3 days",
        "5 days",
        "7 days",
        "10 days",
        "14 days",
        "21 days",
        "30 days",
      ];
      if (!query) {
        return durations;
      }
      return durations.filter((item) => item.includes(query));
    }

    if (context === "instructions") {
      const instructions = [
        "After meals",
        "Before meals",
        "With meals",
        "Empty stomach",
        "At bedtime",
        "With water",
        "With lukewarm water",
        "SOS only",
        "Do not crush",
        "Swallow whole",
        "Apply on affected area",
        "Shake well before use",
        "Avoid alcohol",
        "Complete full course",
      ];
      if (!query) {
        return instructions.slice(0, 10);
      }
      return instructions.filter((item) => item.toLowerCase().includes(query));
    }

    return [];
  }, [smartCtx, medicationDB]);

  const smartGhostText = useMemo(() => {
    const { currentToken } = smartCtx;
    if (!currentToken.trim() || smartChips.length === 0) {
      return "";
    }
    const selected = smartChips[smartChipIdx] || smartChips[0];
    if (!selected) {
      return "";
    }
    if (selected.toLowerCase().startsWith(currentToken.toLowerCase())) {
      return selected.slice(currentToken.length);
    }
    return "";
  }, [smartCtx, smartChips, smartChipIdx]);

  const smartContextLabel = useMemo(() => {
    const labels: Record<SmartContext, string> = {
      medication: "Medications",
      strength: "Strengths",
      frequency: "Frequency",
      duration: "Duration",
      instructions: "Instructions",
      freetext: "",
    };
    return labels[smartCtx.context] || "";
  }, [smartCtx.context]);

  const acceptSmartChip = (chip: string) => {
    const { beforeToken, context } = smartCtx;
    let nextValue = beforeToken;

    if (nextValue.length > 0 && !nextValue.endsWith(" ")) {
      nextValue += " ";
    }

    if (context === "instructions" && !nextValue.includes(" - ")) {
      nextValue = `${nextValue.trimEnd()} - `;
    }

    nextValue += `${chip} `;
    setSmartInput(nextValue);
    setSmartChipIdx(0);
    smartInputRef.current?.focus();
  };

  const parseQuickPrescription = (text: string): PrescriptionItem => {
    const words = text.trim().split(/\s+/);
    let medication = "";
    let dosage = "";
    let frequency = "";
    let duration = "";
    let instructions = "";
    let type = "Tablet";
    let route = "Oral";
    let startIndex = 0;
    const firstLower = words[0]?.toLowerCase() || "";

    if (typeShortMap[firstLower]) {
      type = typeShortMap[firstLower];
      startIndex = 1;
    }

    const dosagePattern = /\d+\.?\d*\s*(mg|mcg|ml|units|u|%|g|iu)/i;
    const frequencyPattern = /\b(\d-\d-\d(-\d)?|OD|BD|TDS|QID|SOS|HS|STAT)\b/i;
    const durationPattern = /\b(\d+\s*(days?|weeks?|months?))\b/i;
    const instructionPattern = /\s-\s(.+)$/;
    const fullText = words.slice(startIndex).join(" ");
    const instructionMatch = fullText.match(instructionPattern);

    if (instructionMatch) {
      instructions = instructionMatch[1].trim();
    }

    const textWithoutInstructions = instructionMatch
      ? fullText.slice(0, instructionMatch.index)
      : fullText;
    const durationMatch = textWithoutInstructions.match(durationPattern);
    if (durationMatch) {
      duration = durationMatch[1].trim();
    }

    const frequencyMatch = textWithoutInstructions.match(frequencyPattern);
    if (frequencyMatch) {
      frequency = normalizeFrequencyCode(frequencyMatch[1]);
    }

    const dosageMatch = textWithoutInstructions.match(dosagePattern);
    if (dosageMatch) {
      dosage = dosageMatch[0].trim();
    }

    medication = textWithoutInstructions
      .replace(dosagePattern, "")
      .replace(frequencyPattern, "")
      .replace(durationPattern, "")
      .replace(/\s+/g, " ")
      .trim();

    const matchedMedicine = medicationDB.find(
      (item) => item.name.toLowerCase() === medication.toLowerCase(),
    );

    if (matchedMedicine) {
      medication = matchedMedicine.name;
      type = matchedMedicine.type || type;
      route = matchedMedicine.route || route;
      if (!dosage) {
        dosage =
          matchedMedicine.strengths?.[0] || matchedMedicine.strength || "";
      }
      if (!frequency) {
        frequency = normalizeFrequencyCode(matchedMedicine.defaultFreq || "OD");
      }
    }

    return {
      id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      medication,
      dosage,
      frequency: frequency || "OD",
      duration,
      instructions,
      type,
      route,
      rawText: text,
      medicineId: matchedMedicine?.id,
      // Typed via the Smart box but authored by the doctor, so it belongs in the
      // manual Prescriptions list on the left rather than the AI panel.
      source: "manual",
    };
  };

  const addQuickPrescription = () => {
    const text = smartInput.trim();
    if (!text) {
      return;
    }

    const parsed = parseQuickPrescription(text);
    if (!parsed.medication) {
      toast.error("Enter a valid medicine name");
      return;
    }

    setPrescriptions((prev) => [...prev, parsed]);
    // The item lands in the manual list on the left, which the doctor may have
    // collapsed — expand it so the medicine is visibly added.
    setPrescriptionsOpenSignal((value) => value + 1);
    setSmartInput("");
    setSmartChipIdx(0);
    toast.success(`${parsed.medication} added`);
    setTimeout(() => smartInputRef.current?.focus(), 50);
  };

  const handleQuickPrescriptionKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (event.key === "Tab" && smartChips.length > 0) {
      event.preventDefault();
      acceptSmartChip(smartChips[smartChipIdx] || smartChips[0]);
      return;
    }

    if (event.key === "ArrowDown" && smartChips.length > 1) {
      event.preventDefault();
      setSmartChipIdx((prev) => Math.min(prev + 1, smartChips.length - 1));
      return;
    }

    if (event.key === "ArrowUp" && smartChips.length > 1) {
      event.preventDefault();
      setSmartChipIdx((prev) => Math.max(prev - 1, 0));
      return;
    }

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (smartChips.length > 0 && smartCtx.currentToken.trim()) {
        acceptSmartChip(smartChips[smartChipIdx] || smartChips[0]);
      } else if (smartInput.trim()) {
        addQuickPrescription();
      }
    }
  };

  const createPrescriptionId = () => {
    prescriptionIdRef.current += 1;
    return `rx-${consultation.id ?? "consultation"}-${prescriptionIdRef.current}`;
  };

  const mapAiSuggestionToPrescription = (item: any): PrescriptionItem => ({
    id:
      typeof item.id === "string" && item.id
        ? `rx-${item.id}`
        : createPrescriptionId(),
    medication: item.medication || "",
    dosage: item.dosage || "",
    frequency: normalizeFrequencyCode(item.frequency || "OD"),
    duration: item.duration || "",
    instructions: item.instructions || "",
    type: item.type || "Tablet",
    route: item.route || "Oral",
    rawText: item.rawText || undefined,
    // When to take it and from which day, as the conversation said.
    timing: item.timing || undefined,
    startFrom: item.startFrom || undefined,
    source: "ai",
  });


  const acceptAiSuggestion = (item: any) => {
    const nextItem = mapAiSuggestionToPrescription(item);
    setPrescriptions((prev) => [...prev, nextItem]);
    aiSession.removeSuggestion(item.id);
    toast.success(`${nextItem.medication} added to prescription`);
  };

  const acceptAllAiSuggestions = () => {
    if (aiSession.suggestions.length === 0) {
      return;
    }

    const nextItems = aiSession.suggestions.map(mapAiSuggestionToPrescription);
    setPrescriptions((prev) => [...prev, ...nextItems]);
    aiSession.clearSuggestions();
    toast.success(`${nextItems.length} medications added from AI suggestions`);
  };

  // Copy a past prescription (from the Patient Journey → Prescriptions tab) into
  // the left-side MANUAL prescription composer so the doctor can reuse it.
  const copyJourneyPrescriptionToManual = (medications: any[]) => {
    if (!Array.isArray(medications) || medications.length === 0) {
      toast.error("No medications to copy from this prescription");
      return;
    }
    // A medicine already on this prescription — copied before, typed in, or
    // suggested by AI — is not added a second time.
    const { added, skipped } = pickNewMedications(
      prescriptions.map((rx) => rx.medication),
      medications,
    );
    if (added.length === 0) {
      toast.info(
        medications.length === 1
          ? "Already in this prescription"
          : "All of these are already in this prescription",
      );
      return;
    }
    const copied: PrescriptionItem[] = added.map((medication) => ({
      id: createPrescriptionId(),
      medication: medication?.medication || "",
      dosage: medication?.dosage || "",
      frequency: normalizeFrequencyCode(medication?.frequency || "OD"),
      duration: medication?.duration || "",
      instructions: medication?.instructions || "",
      type: medication?.type || "Tablet",
      route: medication?.route || "Oral",
      source: "manual",
    }));
    // Checked again against the latest list, so two quick clicks inside one
    // render cannot both get through.
    setPrescriptions((prev) => [
      ...prev,
      ...pickNewMedications(
        prev.map((rx) => rx.medication),
        copied,
      ).added,
    ]);
    setPrescriptionsOpenSignal((value) => value + 1);
    toast.success(
      `${copied.length} medication${copied.length === 1 ? "" : "s"} copied to prescription${
        skipped ? ` · ${skipped} already there` : ""
      }`,
    );
  };

  // Move AI-dictated medicines into the left-side MANUAL composer, one at a time or
  // all at once, so the doctor decides what is actually prescribed. Flipping the
  // source (rather than copying) keeps a single row, preserving any edits already
  // made and its position in the shared list.
  const moveAiSmartToManual = (rxIds: string[]) => {
    if (rxIds.length === 0) {
      return;
    }

    const targetIds = new Set(rxIds);
    setPrescriptions((prev) =>
      prev.map((rx) =>
        targetIds.has(rx.id) ? { ...rx, source: "manual" } : rx,
      ),
    );
    setPrescriptionsOpenSignal((value) => value + 1);
    toast.success(
      `${rxIds.length} medication${rxIds.length === 1 ? "" : "s"} added to prescription`,
    );
  };

  const currentAiState = useMemo(
    () =>
      mergeStartConsultationAiState({
        currentAiState:
          aiSession.processedAiState ?? prescriptionDetail?.aiState ?? null,
        transcriptLines: aiSession.transcriptLines,
        suggestions: aiSession.suggestions,
        recording: aiSession.recording ?? null,
      }),
    [
      aiSession.processedAiState,
      aiSession.recording,
      aiSession.suggestions,
      aiSession.transcriptLines,
      prescriptionDetail?.aiState,
    ],
  );
  const aiRequestPayload = useMemo(() => {
    if (!currentAiState) {
      return null;
    }

    const debug = currentAiState.requestDebug ?? null;
    return {
      generatedAt: debug?.generatedAt ?? null,
      prompts: debug?.prompts ?? [],
      transcript:
        debug?.transcript ?? currentAiState.transcript.join("\n") ?? "",
      ragContext: debug?.ragContext ?? null,
      patientClinicalContext: debug?.patientClinicalContext ?? null,
      aiResponseData: {
        suggestions: currentAiState.suggestions,
        reportPayload: currentAiState.reportPayload,
        aiReportSections: currentAiState.aiReportSections,
      },
    };
  }, [currentAiState]);

  const formatAiPayloadJson = useCallback((value: unknown) => {
    if (value === null || value === undefined) {
      return "null";
    }

    return JSON.stringify(value, null, 2);
  }, []);

  const buildAiDebugExport = useCallback(() => {
    if (!currentAiState || !aiRequestPayload) {
      return null;
    }

    return {
      exportedAt: new Date().toISOString(),
      consultationId: consultation.id,
      appointmentId: consultation.appointmentId,
      patientId: consultation.patientId,
      doctorId: consultation.doctorId,
      aiPayload: aiRequestPayload,
      aiState: currentAiState,
    };
  }, [aiRequestPayload, consultation, currentAiState]);

  const copyAiDebugJson = useCallback(async () => {
    const debugExport = buildAiDebugExport();
    if (!debugExport) {
      toast.error("No AI debug payload available.");
      return;
    }

    try {
      await navigator.clipboard.writeText(JSON.stringify(debugExport, null, 2));
      toast.success("AI debug JSON copied");
    } catch {
      toast.error("Unable to copy AI debug JSON.");
    }
  }, [buildAiDebugExport]);

  const exportAiDebugJson = useCallback(() => {
    const debugExport = buildAiDebugExport();
    if (!debugExport) {
      toast.error("No AI debug payload available.");
      return;
    }

    const blob = new Blob([JSON.stringify(debugExport, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const safeConsultationId = String(consultation.id || "consultation")
      .replace(/[^a-zA-Z0-9-]/g, "-")
      .slice(0, 80);
    link.href = url;
    link.download = `ai-debug-${safeConsultationId}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success("AI debug JSON exported");
  }, [buildAiDebugExport, consultation.id]);

  const openQuickPrescriptionComposer = () => {
    if (aiSession.isRecording || aiSession.isPaused) {
      toast.error("Stop the current AI recording before switching modes.");
      return;
    }

    setPrescriptionsOpenSignal((value) => value + 1);
    setPrescriptionComposerMode("quick");
    setSmartInput("");
    setSmartChipIdx(0);
    setTimeout(() => smartInputRef.current?.focus(), 60);
  };

  const openAiPrescriptionComposer = () => {
    setPrescriptionsOpenSignal((value) => value + 1);
    setPrescriptionComposerMode("ai");
    setSmartInput("");
    setSmartChipIdx(0);
  };

  const closePrescriptionComposer = () => {
    if (aiSession.isRecording || aiSession.isPaused) {
      toast.error(
        "Stop the current AI recording before closing AI Scribe.",
      );
      return;
    }

    setPrescriptionComposerMode(null);
    setSmartInput("");
    setSmartChipIdx(0);
  };

  const getPrescriptionModeMeta = () => {
    if (prescriptionComposerMode === "ai") {
      return {
        label: "AI",
        itemLabel: "AI",
        Icon: Brain,
      };
    }

    if (prescriptionComposerMode === "quick") {
      return {
        label: "Smart",
        itemLabel: "Smart",
        Icon: Sparkles,
      };
    }

    if (prescriptions.length > 0) {
      return {
        label: "Manual",
        itemLabel: "Manual",
        Icon: PenLine,
      };
    }

    return {
      label: "AI",
      itemLabel: "AI",
      Icon: Brain,
    };
  };

  const startAiPrescriptionCapture = async () => {
    try {
      await aiSession.start("prescription");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to start AI transcription",
      );
    }
  };

  const stopAiPrescriptionCapture = async () => {
    try {
      const processed = await aiSession.stop();
      if (!processed) {
        return;
      }
      toast.success("AI consultation capture processed");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to stop AI transcription",
      );
    }
  };

  const pauseAiPrescriptionCapture = async () => {
    try {
      await aiSession.pause();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to pause AI transcription",
      );
    }
  };

  const resumeAiPrescriptionCapture = async () => {
    try {
      await aiSession.resume();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to continue AI transcription",
      );
    }
  };

  const retryAiPrescriptionCapture = async () => {
    try {
      const processed = await aiSession.retryProcessing();
      if (!processed) {
        return;
      }
      toast.success("AI consultation capture processed");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to retry AI transcription",
      );
    }
  };

  const uploadAiPrescriptionAudio = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) {
      return;
    }

    try {
      const processed = await aiSession.processUploadedAudio(file);
      if (!processed) {
        return;
      }
      toast.success("Uploaded audio processed");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Unable to process audio file",
      );
    }
  };

  const continueAiPrescriptionCapture = async () => {
    try {
      await aiSession.continueRecording();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to continue AI transcription",
      );
    }
  };

  const clearAndStartNewAiPrescriptionCapture = async () => {
    try {
      setPrescriptionDetail((currentDetail) =>
        currentDetail
          ? {
              ...currentDetail,
              context: {
                ...currentDetail.context,
                entryMode:
                  currentDetail.context.entryMode === "ai"
                    ? "manual"
                    : currentDetail.context.entryMode,
              },
              aiState: null,
            }
          : currentDetail,
      );
      await aiSession.reset();
      await aiSession.start("prescription");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to clear and start a new AI recording",
      );
    }
  };

  const formatElapsedTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  const canContinueAiCapture =
    aiSession.displayEntries.length > 0 || aiSession.hasRetriableRecording;
  const aiPlaybackRecording = aiSession.playbackRecording;
  const aiBackgroundMessage = aiSession.backgroundMessage;

  useEffect(() => {
    if (prescriptionComposerMode !== "ai") {
      if (aiVoiceVisualizer.isRecordingInProgress) {
        aiVoiceVisualizer.stopRecording();
      }
      if (!aiVoiceVisualizer.isCleared) {
        aiVoiceVisualizer.clearCanvas();
      }
      return;
    }

    if (aiSession.isRecording) {
      if (
        !aiVoiceVisualizer.isRecordingInProgress &&
        !aiVoiceVisualizer.isProcessingStartRecording
      ) {
        aiVoiceVisualizer.startRecording();
      }
      return;
    }

    if (aiVoiceVisualizer.isRecordingInProgress) {
      aiVoiceVisualizer.stopRecording();
    }
    if (!aiVoiceVisualizer.isCleared) {
      aiVoiceVisualizer.clearCanvas();
    }
  }, [aiSession.isRecording, aiVoiceVisualizer, prescriptionComposerMode]);

  const renderPrescriptionModeMenu = (
    className: string,
    iconClassName = "w-3 h-3 mr-1",
  ) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={className}>
          {(() => {
            const { Icon, label } = getPrescriptionModeMeta();
            return (
              <>
                <Icon className={iconClassName} />
                {label}
              </>
            );
          })()}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-40 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800"
      >
        <DropdownMenuItem
          className="text-xs text-gray-700 dark:text-zinc-300 cursor-pointer"
          onClick={openAiPrescriptionComposer}
        >
          <Brain className="w-3.5 h-3.5 mr-2" />
          AI
        </DropdownMenuItem>
        <DropdownMenuItem
          className="text-xs text-gray-700 dark:text-zinc-300 cursor-pointer"
          onClick={openQuickPrescriptionComposer}
        >
          <Sparkles className="w-3.5 h-3.5 mr-2" />
          Smart
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const openLabOrderPanel = useCallback(() => {
    setLabOrderDraft((current) => {
      if (current) {
        return current;
      }
      // Not seeded from the consultation's Clinical Notes: the lab order
      // carries its Lab Instructions only (27-10-2026).
      return createEmptyConsultationLabOrderDraft();
    });
    setIsLabOrderPanelOpen(true);
  }, []);

  const handleSaveLabOrderDraft = useCallback(
    (nextDraft: ConsultationLabOrderDraft) => {
      setLabOrderDraft(nextDraft);
    },
    [],
  );

  const handleLabOrderPanelOpenChange = useCallback((open: boolean) => {
    if (!open) {
      setLabOrderDraft((current) =>
        current && !current.labOrderId && current.tests.length === 0
          ? null
          : current,
      );
    }
    setIsLabOrderPanelOpen(open);
  }, []);

  const removeUnsavedLabOrderDraft = useCallback(() => {
    if (labOrderDraft?.labOrderId) {
      toast.error(
        "Persisted lab orders can be edited from the panel or Lab module.",
      );
      return;
    }
    setLabOrderDraft(null);
    setIsLabOrderPanelOpen(false);
  }, [labOrderDraft]);

  const isPersistingConsultation = isSavingVitals || activeSaveAction !== null;

  const persistChiefComplaint = useCallback(async () => {
    const nextChiefComplaint = chiefComplaint.trim();
    const lastSavedChiefComplaint = persistedChiefComplaint.trim();

    if (nextChiefComplaint === lastSavedChiefComplaint) {
      return;
    }

    await appointmentsService.updateAppointment(consultation.id, {
      reason: nextChiefComplaint,
    });
    setPersistedChiefComplaint(nextChiefComplaint);
  }, [chiefComplaint, consultation.id, persistedChiefComplaint]);

  const getValidatedVitalsValues = async () => {
    vitalsForm.clearErrors("root");
    const isValid = await vitalsForm.trigger();
    if (!isValid) {
      vitalsForm.setError("root", {
        type: "manual",
        message: "Fix vitals errors before saving.",
      });
      return null;
    }
    return vitalsForm.getValues();
  };

  const saveConsultationLabOrder = useCallback(async () => {
    if (!canUseLabOrders) {
      return null;
    }

    const payload = buildConsultationLabOrderPayload(labOrderDraft, {
      patientId: consultation.patientId,
      doctorId: consultation.doctorId,
      consultationId: consultation.id,
      orderDate: consultation.date,
    });

    if (!payload) {
      return null;
    }

    let savedOrder = labOrderDraft?.labOrderId
      ? await labService.updateOrder(labOrderDraft.labOrderId, payload)
      : await labService.createOrder(payload);

    // A report from an outside lab, attached in the form: imported once the
    // order exists — AI reads it into the tests it covers (for the lab to
    // verify), and those tests leave the bill. Non-fatal: the order is saved.
    const externalReport = labOrderDraft?.externalReport;
    if (externalReport && externalReport.testIds.length > 0) {
      try {
        const imported = await labService.importExternalReport(savedOrder.id, {
          testIds: externalReport.testIds,
          externalLabName: externalReport.externalLabName,
          reportDate: externalReport.reportDate,
          file: externalReport.file,
        });
        savedOrder = imported.order;
        toast.success(
          imported.extractedValues > 0
            ? `Outside report attached — AI read ${imported.extractedValues} value${imported.extractedValues === 1 ? "" : "s"} for the lab to verify.`
            : "Outside report attached for the lab to enter and verify.",
        );
        if (imported.aiMessage) toast.warning(imported.aiMessage);
        if (imported.billingMessage) toast.warning(imported.billingMessage);
      } catch (error) {
        toast.warning(
          error instanceof Error
            ? `Lab order saved. Outside report not attached: ${error.message}`
            : "Lab order saved, but the outside report was not attached.",
        );
      }
    }

    const nextDraft = mapLabOrderToConsultationDraft(savedOrder);
    setLabOrderDraft(nextDraft);
    return savedOrder;
  }, [
    canUseLabOrders,
    consultation.date,
    consultation.doctorId,
    consultation.id,
    consultation.patientId,
    labOrderDraft,
  ]);

  // ── Auto-save ──
  // Everything typed in the consultation is saved a moment after the doctor
  // stops, the same way Save Draft saves it, so leaving the page by mistake
  // loses nothing. Complete still makes the final, signed save.
  const watchedVitals = useWatch({ control: vitalsForm.control });
  const consultationAutosaveSignature = useMemo(
    () =>
      JSON.stringify({
        chiefComplaint,
        diagnoses,
        prescriptions,
        clinicalNotes,
        examination,
        symptoms,
        allergies,
        advisedProcedures,
        advice,
        generalInstructions,
        followUpCount,
        followUpFrequency,
        followUpDate,
        followUpNotes,
        // The order's content only: its ids change once it is saved, and
        // counting them would make every save look like a new change.
        labOrder: labOrderDraft
          ? {
              priority: labOrderDraft.priority,
              tests: labOrderDraft.tests.map((test) => test.testId),
              discount: labOrderDraft.discount,
              notes: labOrderDraft.notes,
              clinicalNotes: labOrderDraft.clinicalNotes,
              hasReport: Boolean(labOrderDraft.externalReport),
            }
          : null,
        vitals: watchedVitals,
      }),
    [
      chiefComplaint,
      diagnoses,
      prescriptions,
      clinicalNotes,
      examination,
      symptoms,
      allergies,
      advisedProcedures,
      advice,
      generalInstructions,
      followUpCount,
      followUpFrequency,
      followUpDate,
      followUpNotes,
      labOrderDraft,
      watchedVitals,
    ],
  );
  // A signed prescription is not auto-saved: saving it as a draft would undo
  // the signature (and is refused once the pharmacy has dispensed against it).
  const isPrescriptionSigned =
    prescriptionDetail?.context.prescriptionStatus === "prescribed";
  const consultationAutosave = useDebouncedAutosave({
    signature: consultationAutosaveSignature,
    enabled:
      !isPrescriptionDetailLoading && isPrescriptionLoadOk && !isPrescriptionSigned,
    paused: isPersistingConsultation,
    delayMs: 2500,
    save: async () => {
      await persistChiefComplaint();
      await savePrescriptionProgress("drafted", { hydrate: false });
      await saveConsultationLabOrder();
      // Validated inside: values that cannot be saved are simply left for the
      // doctor to correct, without an error popping up mid-typing.
      await saveConsultationStartVitals(consultation.id, vitalsForm.getValues(), {
        upsertAppointmentVitals: appointmentsService.upsertAppointmentVitals,
      });
    },
  });

  // Observations — the note kept on the patient's record and shown as
  // "Observations" on every visit. Seeded once from the snapshot, so the
  // baseline is what the patient already had.
  const patientNotesAutosave = useDebouncedAutosave({
    signature: patientNotes,
    enabled: hasLoadedPatientNotes,
    delayMs: 1500,
    save: async () => {
      const trimmedNote = patientNotes.trim();
      await updatePatientNotes(consultation.patientId, trimmedNote);
      setPatientSidebarHistory((previous) =>
        previous
          ? {
              ...previous,
              patient: {
                ...previous.patient,
                importantNotes: trimmedNote ? trimmedNote : null,
              },
            }
          : previous,
      );
    },
  });

  const doctorNoteAutosave = useDebouncedAutosave({
    signature: JSON.stringify({
      items: doctorNoteItems,
      sharedWith: doctorNoteSharedWith,
    }),
    enabled: isDoctorNoteLoaded,
    delayMs: 1500,
    save: async () => {
      await appointmentsService.saveAppointmentDoctorNote(consultation.id, {
        items: doctorNoteItems,
        sharedWithUserIds: doctorNoteSharedWith,
      });
    },
  });

  const handleSaveDraft = async () => {
    if (isPersistingConsultation) {
      return;
    }

    const vitalsValues = await getValidatedVitalsValues();
    if (!vitalsValues) {
      return;
    }

    const toastId = toast.loading("Saving consultation draft...");

    try {
      setActiveSaveAction("draft");
      setIsSavingVitals(true);
      await persistChiefComplaint();
      await savePrescriptionProgress("drafted");
      await saveConsultationLabOrder();
      const result = await saveConsultationStartVitals(
        consultation.id,
        vitalsValues,
        {
          upsertAppointmentVitals: appointmentsService.upsertAppointmentVitals,
        },
      );

      if (!result.ok) {
        vitalsForm.setError("root", {
          type: "manual",
          message: "Fix vitals errors before saving.",
        });
        toast.error("Fix vitals errors before saving.", { id: toastId });
        return;
      }

      vitalsForm.clearErrors("root");
      toast.success("Consultation draft saved", { id: toastId });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to save consultation draft";
      vitalsForm.setError("root", { type: "manual", message });
      toast.error(message, { id: toastId });
    } finally {
      setIsSavingVitals(false);
      setActiveSaveAction(null);
    }
  };

  const savePrescriptionProgress = useCallback(
    async (
      status: "drafted" | "prescribed",
      options: { hydrate?: boolean } = {},
    ) => {
      const hasMedicationItems = prescriptions.some(
        (item) => item.medication.trim().length > 0,
      );
      const hasConsultationContent =
        diagnoses.length > 0 ||
        hasMedicationItems ||
        chiefComplaint.trim().length > 0 ||
        clinicalNotes.trim().length > 0 ||
        symptoms.length > 0 ||
        allergies.length > 0 ||
        plannedProcedures.length > 0 ||
        procedureInstructions.trim().length > 0 ||
        generalInstructions.trim().length > 0 ||
        followUpCount.trim().length > 0 ||
        followUpFrequency.length > 0 ||
        followUpNotes.trim().length > 0 ||
        examination.trim().length > 0 ||
        hasPersistableAiState(currentAiState);

      if (!hasConsultationContent && !prescriptionDetail) {
        return null;
      }

      const detail = await appointmentsService.upsertAppointmentPrescription(
        consultation.id,
        buildStartConsultationPrescriptionPayload({
          status,
          composerMode: prescriptionComposerMode,
          diagnosis: diagnoses,
          prescriptions,
          clinicalNotes,
          symptoms,
          allergies,
          advisedProcedures,
          advice,
          generalInstructions,
          followUpCount,
          followUpFrequency,
          followUpDate,
          followUpNotes,
          examination,
          aiState: currentAiState,
          existingDetail: prescriptionDetail,
          medicines: mergeMedicineCatalogues(
            medicationDB,
            remoteMedicationMatches,
          ),
        }),
      );

      // Auto-save keeps only the server's record: writing the answer back into
      // the form would undo whatever was typed while the request was out.
      if (options.hydrate === false) {
        setPrescriptionDetail(detail);
      } else {
        applyPrescriptionDetail(detail);
      }
      return detail;
    },
    [
      applyPrescriptionDetail,
      medicationDB,
      remoteMedicationMatches,
      clinicalNotes,
      consultation.id,
      currentAiState,
      diagnoses,
      followUpCount,
      followUpFrequency,
      followUpDate,
      followUpNotes,
      chiefComplaint,
      prescriptionComposerMode,
      prescriptionDetail,
      prescriptions,
      symptoms,
      allergies,
      advisedProcedures,
      plannedProcedures,
      procedureInstructions,
      advice,
      generalInstructions,
      examination,
    ],
  );

  const handleConfirmStartUnpaid = unpaidStartForm.handleSubmit(
    async (values) => {
      if (!unpaidStartDialog || isSubmittingUnpaidStart) {
        return;
      }

      const reason =
        values.reasonOption === "other"
          ? (values.reasonOther ?? "").trim()
          : values.reasonOption;

      try {
        setIsSubmittingUnpaidStart(true);
        await appointmentsService.startConsultationUnpaid(
          unpaidStartDialog.appointmentId,
          { reason },
        );

        const completionResult = await advanceConsultationToCompleted(
          unpaidStartDialog.appointmentId,
          {
            updateAppointmentStatus:
              appointmentsService.updateAppointmentStatus,
          },
          "in_consultation",
        );

        if (!completionResult.ok) {
          throw new Error(
            "Failed to complete consultation after unpaid consultation start.",
          );
        }

        setAppointmentStatusOverride("completed");
        setUnpaidStartDialog(null);
        unpaidStartForm.reset({
          reasonOption: "",
          reasonOther: "",
        });
        vitalsForm.clearErrors("root");
        toast.success(
          `${joinRefs(["Consultation", displayRef(consultation.displayId, consultation.id)], " ")} completed successfully`,
        );
        navigateTo("/opd/consultations");
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Failed to complete consultation without payment";
        vitalsForm.setError("root", { type: "manual", message });
        toast.error(message);
      } finally {
        setIsSubmittingUnpaidStart(false);
      }
    },
  );

  const handleCompleteConsultation = async () => {
    if (isPersistingConsultation) {
      return;
    }

    if (diagnoses.length === 0) {
      toast.error("Please add at least one diagnosis before completing");
      return;
    }

    const vitalsValues = await getValidatedVitalsValues();
    if (!vitalsValues) {
      return;
    }

    const toastId = toast.loading("Completing consultation...");

    try {
      setActiveSaveAction("complete");
      setIsSavingVitals(true);
      await persistChiefComplaint();
      await savePrescriptionProgress("prescribed");
      await saveConsultationLabOrder();
      const result = await completeConsultationStartWithVitals(
        consultation.id,
        vitalsValues,
        {
          upsertAppointmentVitals: appointmentsService.upsertAppointmentVitals,
          updateAppointmentStatus: appointmentsService.updateAppointmentStatus,
        },
        currentAppointmentStatus,
      );

      if (!result.ok) {
        if (
          result.error === "unpaid_start_required" &&
          canBypassUnpaidConsultationGate
        ) {
          vitalsForm.clearErrors("root");
          unpaidStartForm.reset({
            reasonOption: "",
            reasonOther: "",
          });
          setUnpaidStartDialog({
            appointmentId: consultation.id,
            patientLabel: consultation.patientName,
          });
          toast.dismiss(toastId);
          return;
        }

        const message =
          result.error === "unpaid_start_required"
            ? "Consultation cannot start until consultation invoice is paid or waived."
            : "Fix vitals errors before saving.";
        vitalsForm.setError("root", {
          type: "manual",
          message,
        });
        toast.error(message, { id: toastId });
        return;
      }

      setAppointmentStatusOverride("completed");
      clearConsultationStart(consultation.id);
      vitalsForm.clearErrors("root");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Failed to complete consultation";
      vitalsForm.setError("root", { type: "manual", message });
      toast.error(message, { id: toastId });
      return;
    } finally {
      setIsSavingVitals(false);
      setActiveSaveAction(null);
    }

    toast.success(
      `${joinRefs(["Consultation", displayRef(consultation?.displayId, consultation?.id)], " ")} completed successfully`,
      { id: toastId },
    );
    navigateTo("/opd/consultations");
  };

  const handleCancelConsultation = () => {
    navigateTo("/opd/consultations");
  };

  /**
   * The printed consultation is the branded summary the server renders from
   * the saved record, so whatever is on screen is saved first — otherwise the
   * last few seconds of typing (inside the autosave delay) would be missing
   * from the sheet. A signed consultation is already final and is not touched.
   */
  const saveBeforePrint = async () => {
    if (isPrescriptionSigned) {
      return;
    }
    await persistChiefComplaint();
    await savePrescriptionProgress("drafted", { hydrate: false });
    await saveConsultationLabOrder();
    await saveConsultationStartVitals(consultation.id, vitalsForm.getValues(), {
      upsertAppointmentVitals: appointmentsService.upsertAppointmentVitals,
    });
  };

  /**
   * The summary PDF, in `template` or the clinic's default design, with a
   * fresh URL so no cached copy is shown.
   */
  const printableSummaryUrl = (template?: ConsultationPrintTemplate) => {
    const base = appointmentsService.getAppointmentSummaryPdfUrl(
      consultation.id,
      template,
    );
    return `${base}${base.includes("?") ? "&" : "?"}v=${Date.now()}`;
  };

  const [previewView, setPreviewView] =
    useState<ConsultationSummaryView | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [isSwitchingTemplate, setIsSwitchingTemplate] = useState(false);

  /** Another design for this one print; nothing is saved by switching. */
  const handlePreviewTemplateChange = async (
    template: ConsultationPrintTemplate,
  ) => {
    setIsSwitchingTemplate(true);
    setPreviewError(null);
    try {
      setPreviewView(
        await appointmentsService.getAppointmentSummaryView(
          consultation.id,
          template,
        ),
      );
    } catch (error) {
      setPreviewError(
        error instanceof Error ? error.message : "Could not load that design",
      );
    } finally {
      setIsSwitchingTemplate(false);
    }
  };

  /**
   * Preview is the summary drawn as a page — the same content, from the same
   * server builder, as the PDF that Print and Download produce.
   */
  const handlePreview = async () => {
    setShowPreview(true);
    setPreviewView(null);
    setPreviewError(null);
    try {
      await saveBeforePrint();
      setPreviewView(
        await appointmentsService.getAppointmentSummaryView(consultation.id),
      );
    } catch (error) {
      setPreviewError(
        error instanceof Error
          ? error.message
          : "Could not save the consultation for preview",
      );
    }
  };

  const handlePrint = async () => {
    // Opened before the save so the browser treats it as the click's own
    // window rather than a blocked pop-up, then pointed at the PDF.
    const printWindow = window.open("", "_blank");
    try {
      await saveBeforePrint();
      const url = buildPdfUrlWithDisposition(printableSummaryUrl(), "inline");
      if (printWindow) {
        printWindow.opener = null;
        printWindow.location.href = url;
      } else {
        openInlinePdf(url);
      }
    } catch (error) {
      printWindow?.close();
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not save the consultation before printing",
      );
    }
  };

  const patientInitials = consultation.patientName
    .split(" ")
    .map((n) => n[0])
    .join("")
    .slice(0, 2);

  const isVideoMode = consultation.mode === "Video";
  const desktopSplitRef = useRef<HTMLDivElement | null>(null);
  const isResizingRef = useRef(false);
  // The handle between the two columns. Its width is remembered in this
  // browser, so the next consultation opens the way the doctor left it.
  // Starts at the default and picks up the saved width after mount: reading
  // storage while rendering would differ between server and browser.
  const [sidePanelWidth, setSidePanelWidth] = useState(SIDE_PANEL_DEFAULT_WIDTH);

  const fitSidePanelWidth = (nextWidth: number) =>
    clampSidePanelWidth(
      nextWidth,
      desktopSplitRef.current?.getBoundingClientRect().width ?? 0,
    );

  const setAndRememberSidePanelWidth = (nextWidth: number) => {
    const width = fitSidePanelWidth(nextWidth);
    setSidePanelWidth(width);
    try {
      window.localStorage.setItem(SIDE_PANEL_STORAGE_KEY, String(width));
    } catch {
      // Private window or blocked storage: the width just is not remembered.
    }
  };

  // Pointer events, so a pen or a touch screen can drag it as well as a mouse.
  const handleResizeStart = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    isResizingRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const handleResizeKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      // The handle moves the way the arrow points: left widens the panel.
      const step =
        event.key === "ArrowLeft" ? SIDE_PANEL_KEY_STEP : -SIDE_PANEL_KEY_STEP;
      setAndRememberSidePanelWidth(sidePanelWidth + step);
    } else if (event.key === "Home" || event.key === "Enter") {
      event.preventDefault();
      setAndRememberSidePanelWidth(SIDE_PANEL_DEFAULT_WIDTH);
    }
  };

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      if (!isResizingRef.current || !desktopSplitRef.current) {
        return;
      }

      const bounds = desktopSplitRef.current.getBoundingClientRect();
      setSidePanelWidth(
        clampSidePanelWidth(bounds.right - event.clientX, bounds.width),
      );
    };

    const stopResizing = () => {
      if (!isResizingRef.current) {
        return;
      }

      isResizingRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      setSidePanelWidth((width) => {
        try {
          window.localStorage.setItem(SIDE_PANEL_STORAGE_KEY, String(width));
        } catch {
          // Not remembered; nothing else depends on it.
        }
        return width;
      });
    };

    const handleWindowResize = () => {
      const containerWidth =
        desktopSplitRef.current?.getBoundingClientRect().width ?? 0;
      setSidePanelWidth((currentWidth) =>
        clampSidePanelWidth(currentWidth, containerWidth),
      );
    };

    try {
      const saved = readStoredSidePanelWidth(
        window.localStorage.getItem(SIDE_PANEL_STORAGE_KEY),
      );
      if (saved !== null) {
        setSidePanelWidth(saved);
      }
    } catch {
      // No storage: the default stands.
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing);
    window.addEventListener("pointercancel", stopResizing);
    window.addEventListener("resize", handleWindowResize);

    handleWindowResize();

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
      window.removeEventListener("pointercancel", stopResizing);
      window.removeEventListener("resize", handleWindowResize);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, []);

  const patientSidebarSummary = patientSidebarHistory?.patient ?? null;
  const currentPatientJourneyItem =
    patientSidebarHistory?.currentAppointment ?? null;

  // Mirror the allergies captured in this consultation into the sidebar
  // snapshot so the doctor sees left-panel edits live, merged with (and
  // deduplicated against) whatever is already on the patient's record.
  const snapshotAllergies = useMemo(() => {
    const merged: string[] = [];
    const seen = new Set<string>();
    for (const allergy of [
      ...(patientSidebarSummary?.allergies ?? []),
      ...allergies,
    ]) {
      const key = allergy.trim().toLowerCase();
      if (!key || seen.has(key)) {
        continue;
      }
      seen.add(key);
      merged.push(allergy);
    }
    return merged;
  }, [patientSidebarSummary, allergies]);

  // Seed the editable patient note from the loaded snapshot once, then leave it
  // under the doctor's control (so a background sidebar refresh never clobbers
  // an in-progress edit).
  useEffect(() => {
    if (hasLoadedPatientNotes || !patientSidebarSummary) {
      return;
    }
    setPatientNotes(patientSidebarSummary.importantNotes ?? "");
    setHasLoadedPatientNotes(true);
  }, [hasLoadedPatientNotes, patientSidebarSummary]);

  const currentAppointmentStatus =
    appointmentStatusOverride ??
    prescriptionDetail?.context.status ??
    currentPatientJourneyItem?.status ??
    mapConsultationLabelToAppointmentStatus(consultation.status);

  useEffect(() => {
    setIsFullPatientDataOpen(true);
    setActivePatientJourneySection("prescriptions");
    setPatientJourneyData(createEmptyPatientJourneyState());
  }, [consultation.id]);

  const loadPatientJourneySection = useCallback(
    async (
      section: PatientJourneySectionId,
      options: { reset?: boolean } = {},
    ) => {
      const shouldReset = Boolean(options.reset);
      const currentState = patientJourneyData[section];
      if (currentState.isLoading || (!shouldReset && !currentState.hasMore)) {
        return;
      }

      const nextPage = shouldReset ? 1 : currentState.page + 1;
      setPatientJourneyData((current) => ({
        ...current,
        [section]: {
          ...current[section],
          ...(shouldReset
            ? {
                items: [],
                page: 0,
                hasMore: true,
                isLoaded: false,
                totalItems: 0,
              }
            : {}),
          isLoading: true,
          error: null,
        },
      }));

      try {
        let response;
        if (section === "prescriptions") {
          response = await appointmentsService.getPatientJourneyPrescriptions(
            consultation.id,
            nextPage,
            PATIENT_JOURNEY_PAGE_SIZE,
          );
        } else if (section === "notes") {
          response = await appointmentsService.getPatientJourneyNotes(
            consultation.id,
            nextPage,
            PATIENT_JOURNEY_PAGE_SIZE,
          );
        } else if (section === "ai-summaries") {
          response = await appointmentsService.getPatientJourneyAiSummaries(
            consultation.id,
            nextPage,
            PATIENT_JOURNEY_PAGE_SIZE,
          );
        } else if (section === "invoices") {
          response = await appointmentsService.getPatientJourneyInvoices(
            consultation.id,
            nextPage,
            PATIENT_JOURNEY_PAGE_SIZE,
          );
        } else if (section === "lab-orders") {
          response = await appointmentsService.getPatientJourneyLabOrders(
            consultation.id,
            nextPage,
            PATIENT_JOURNEY_PAGE_SIZE,
          );
        } else {
          response = await appointmentsService.getPatientJourneyProcedures(
            consultation.id,
            nextPage,
            PATIENT_JOURNEY_PAGE_SIZE,
          );
        }

        setPatientJourneyData((current) => {
          const previousItems = shouldReset ? [] : current[section].items;
          const totalPages = response.meta?.totalPages ?? nextPage;
          return {
            ...current,
            [section]: {
              items: [...previousItems, ...response.data],
              page: nextPage,
              hasMore: Boolean(response.links?.next) || nextPage < totalPages,
              isLoading: false,
              isLoaded: true,
              totalItems: response.meta?.totalItems ?? response.data.length,
              error: null,
            },
          };
        });
      } catch (error) {
        setPatientJourneyData((current) => ({
          ...current,
          [section]: {
            ...current[section],
            isLoading: false,
            isLoaded: true,
            error:
              error instanceof Error
                ? error.message
                : "Unable to load patient data",
          },
        }));
      }
    },
    [consultation.id, patientJourneyData],
  );

  useEffect(() => {
    if (!isFullPatientDataOpen) {
      return;
    }

    const ensureSectionLoaded = (sectionId: PatientJourneySectionId) => {
      const sectionState = patientJourneyData[sectionId];
      if (!sectionState.isLoaded && !sectionState.isLoading) {
        void loadPatientJourneySection(sectionId, { reset: true });
      }
    };

    ensureSectionLoaded(activePatientJourneySection);

    // The AI Summary combines prescriptions + lab reports + procedures, so
    // eagerly load those sections when that tab is active.
    if (activePatientJourneySection === "ai-summaries") {
      ensureSectionLoaded("prescriptions");
      // Allergies, diagnoses and recent complaints are on the visit notes.
      ensureSectionLoaded("notes");
      ensureSectionLoaded("lab-orders");
      ensureSectionLoaded("procedures");
    }
  }, [
    activePatientJourneySection,
    isFullPatientDataOpen,
    loadPatientJourneySection,
    patientJourneyData,
  ]);

  const renderRxCard = (
    rx: PrescriptionItem,
    idx: number,
    reorder?: {
      onMoveUp: () => void;
      onMoveDown: () => void;
      canMoveUp: boolean;
      canMoveDown: boolean;
    },
    // Only the AI panel passes this; manual cards are already in the list.
    onAddToManual?: () => void,
  ) => {
    // Same pharmacy catalogue the Smart composer searches, offered under the
    // medication field so a hand-typed Rx gets the same lookup. The prefetched
    // catalogue and the server's own search are merged (deduped by id) so every
    // medicine the pharmacy holds is reachable, not just the first page of it.
    const medicationSuggestions =
      rxSuggestionRowId === rx.id
        ? filterMedicationSuggestions(
            mergeMedicineCatalogues(medicationDB, remoteMedicationMatches),
            rx.medication,
          )
        : [];
    const isMedicationListOpen = medicationSuggestions.length > 0;
    const activeSuggestionIdx = Math.min(
      rxSuggestionIdx,
      Math.max(0, medicationSuggestions.length - 1),
    );

    const handleMedicationKeyDown = (
      event: React.KeyboardEvent<HTMLInputElement>,
    ) => {
      if (!isMedicationListOpen) {
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setRxSuggestionIdx(
          Math.min(activeSuggestionIdx + 1, medicationSuggestions.length - 1),
        );
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setRxSuggestionIdx(Math.max(activeSuggestionIdx - 1, 0));
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const picked = medicationSuggestions[activeSuggestionIdx];
        if (!picked) {
          return;
        }
        event.preventDefault();
        applyRxMedicationSuggestion(rx.id, picked);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeRxSuggestions();
      }
    };

    return (
    <div
      key={rx.id}
      className="p-3 rounded-md border border-gray-100 dark:border-zinc-800 bg-gray-50/30 dark:bg-zinc-900/20 space-y-2.5"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1">
          <RxDragHandle />
          <span
            className="text-xs text-gray-500 dark:text-zinc-400"
            style={{ fontWeight: 600 }}
          >
            Rx {idx + 1}
          </span>
        </div>
        <div className="flex items-center gap-0.5">
          {onAddToManual ? (
            <Button
              variant="ghost"
              size="icon"
              className="h-5 w-5 text-gray-400 hover:text-[var(--brand-primary)]"
              onClick={onAddToManual}
              title="Add this medication to the prescription"
            >
              <PlusCircle className="w-3 h-3" />
            </Button>
          ) : null}
          {reorder ? (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="h-5 w-5 text-gray-400 hover:text-gray-700 dark:hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed"
                disabled={!reorder.canMoveUp}
                onClick={reorder.onMoveUp}
                title="Move up"
              >
                <ChevronUp className="w-3 h-3" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-5 w-5 text-gray-400 hover:text-gray-700 dark:hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed"
                disabled={!reorder.canMoveDown}
                onClick={reorder.onMoveDown}
                title="Move down"
              >
                <ChevronDown className="w-3 h-3" />
              </Button>
            </>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5 text-gray-400 hover:text-red-500"
            onClick={() => removePrescription(rx.id)}
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        <div className="relative">
          <Input
            placeholder="Medication name"
            value={rx.medication}
            onChange={(e) => {
              updatePrescription(rx.id, "medication", e.target.value);
              setRxSuggestionRowId(rx.id);
              setRxSuggestionIdx(0);
              setRxMedicationQuery(e.target.value);
            }}
            onFocus={() => {
              setRxSuggestionRowId(rx.id);
              setRxSuggestionIdx(0);
              setRxMedicationQuery(rx.medication);
            }}
            // Delayed so a click on a suggestion lands before the list closes.
            onBlur={() => window.setTimeout(closeRxSuggestions, 150)}
            onKeyDown={handleMedicationKeyDown}
            autoComplete="off"
            className="h-7 text-xs"
          />
          {isMedicationListOpen && (
            <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto overscroll-contain rounded-lg border border-gray-200 bg-white shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
              {medicationSuggestions.map((med, medIdx) => (
                <button
                  key={med.id}
                  type="button"
                  // The list scrolls, so keep the arrow-key selection visible.
                  ref={
                    medIdx === activeSuggestionIdx
                      ? (node) => node?.scrollIntoView({ block: "nearest" })
                      : undefined
                  }
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyRxMedicationSuggestion(rx.id, med);
                  }}
                  className={`flex w-full items-center gap-2 px-2.5 py-2 text-left transition-colors ${
                    medIdx === activeSuggestionIdx
                      ? "bg-gray-50 dark:bg-zinc-800"
                      : "hover:bg-gray-50 dark:hover:bg-zinc-800"
                  }`}
                >
                  <div
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                    style={{
                      backgroundColor:
                        "color-mix(in srgb, var(--brand-primary) 10%, transparent)",
                    }}
                  >
                    <Pill
                      className="h-3 w-3"
                      style={{ color: "var(--brand-primary)" }}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-xs text-gray-900 dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {med.name}
                    </p>
                    {/* The status word that used to end this line has moved into
                        the chip on the right, which says the same thing with a
                        number attached. Kept out of here because this line
                        truncates — the stock was the first thing to be cut off
                        on exactly the long names where it mattered. */}
                    <p className="truncate text-[0.625rem] text-gray-400 dark:text-zinc-500">
                      {[
                        med.genericName,
                        med.strengths[0] || med.strength,
                        med.type,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {(() => {
                    /*
                     * How much the pharmacy has left, which is the question being
                     * asked at this exact moment: can this be filled downstairs
                     * today. `shrink-0` so it survives a long medicine name — the
                     * name truncates, the quantity does not.
                     */
                    const stock = describeMedicineStock(med);
                    if (!stock) {
                      return null;
                    }
                    return (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[0.5625rem] tabular-nums ${
                          stock.tone === "empty"
                            ? "bg-red-500/10 text-red-600 dark:text-red-400"
                            : stock.tone === "low"
                              ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                              : "bg-gray-500/10 text-gray-600 dark:text-zinc-400"
                        }`}
                        style={{ fontWeight: 600 }}
                      >
                        <span aria-hidden="true">{stock.label}</span>
                        <span className="sr-only">{stock.srLabel}</span>
                      </span>
                    );
                  })()}
                  {medIdx === activeSuggestionIdx && (
                    <span className="shrink-0 text-[0.5625rem] text-gray-300 dark:text-zinc-600">
                      Tab ↵
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        <Input
          placeholder="Dosage (e.g. 500mg)"
          value={rx.dosage}
          onChange={(e) =>
            updatePrescription(rx.id, "dosage", e.target.value)
          }
          className="h-7 text-xs"
        />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <Select
          value={rx.frequency}
          onValueChange={(v) => updatePrescription(rx.id, "frequency", v)}
        >
          <SelectTrigger className="h-7 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="OD">OD (Once daily)</SelectItem>
            <SelectItem value="BD">BD (Twice daily)</SelectItem>
            <SelectItem value="TDS">TDS (Thrice daily)</SelectItem>
            <SelectItem value="QID">QID (Four times)</SelectItem>
            <SelectItem value="SOS">SOS (As needed)</SelectItem>
            <SelectItem value="HS">HS (At bedtime)</SelectItem>
            <SelectItem value="STAT">STAT (Immediately)</SelectItem>
          </SelectContent>
        </Select>
        <Input
          placeholder="Duration (e.g. 7 days)"
          value={rx.duration}
          onChange={(e) =>
            updatePrescription(rx.id, "duration", e.target.value)
          }
          className="h-7 text-xs"
        />
        <Input
          placeholder="Instructions"
          value={rx.instructions}
          onChange={(e) =>
            updatePrescription(rx.id, "instructions", e.target.value)
          }
          className="h-7 text-xs"
        />
      </div>
      </div>
    );
  };

  const manualPrescriptions = prescriptions.filter(isManualRx);
  const aiSmartPrescriptions = prescriptions.filter(isAiSmartRx);

  // Templates are suggested on the page's structured diagnoses (the saved
  // prescription keeps them as text).
  const templateDiagnoses = diagnoses
    .map((diagnosis) => ({
      code: diagnosis.code,
      description: diagnosis.description,
    }))
    .filter((diagnosis) => diagnosis.code.trim() || diagnosis.description.trim());

  /**
   * Adds a template's medicines after the rows already on the page. A medicine
   * already prescribed (manual or AI rows) is skipped; general instructions
   * are filled only when empty. The template's own dose and timing are kept,
   * so no AI dosing suggestion is asked for.
   */
  const applyPrescriptionTemplate = (template: PrescriptionTemplate) => {
    // The saved prescription replaces the rows when it lands; anything added
    // before that would vanish after the toast said it was added.
    if (isPrescriptionDetailLoading) {
      return;
    }
    const { toAdd, skipped } = mergeTemplateRows(prescriptions, template.items);
    for (const item of toAdd) {
      appendManualRow({
        medication: item.medication,
        medicineId: item.medicineId ?? undefined,
        type: item.type ?? undefined,
        dosage: item.dosage ?? "",
        frequency: item.frequency ?? "",
        timing: item.timing ?? "",
        duration: item.duration ?? "",
        startFrom: item.startFrom ?? "",
        instructions: item.instructions ?? "",
      });
    }
    if (template.generalInstructions) {
      const fromTemplate = template.generalInstructions;
      setGeneralInstructions((current) =>
        current.trim() ? current : fromTemplate,
      );
    }
    setAppliedTemplateIds((current) => new Set(current).add(template.id));
    prescriptionTemplates.markUsed(template.id);
    const added = `${toAdd.length} medicine${toAdd.length === 1 ? "" : "s"} added`;
    toast.success(
      `Template "${template.name}" applied — ${added}${
        skipped > 0 ? ` (${skipped} already on the list)` : ""
      }`,
    );
  };

  const patientPanel = (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Pill
            className="h-4 w-4 shrink-0"
            style={{ color: "var(--brand-primary)" }}
          />
          <span
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            Prescription Mode
          </span>
        </div>
        {renderPrescriptionModeMenu("h-7 text-xs", "w-3 h-3 mr-1")}
      </div>

      {!isPrescriptionDetailLoading &&
        prescriptionComposerMode === "quick" && (
          <div className="mb-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="flex items-center gap-2 px-4 py-2.5 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900/40">
              <Sparkles
                className="w-3.5 h-3.5"
                style={{ color: "var(--brand-primary)" }}
              />
              <div className="min-w-0 flex-1">
                <span
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  Smart Prescription
                </span>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                  Type naturally. Suggestions adapt as you type.
                </p>
              </div>
              {smartCtx.context !== "medication" &&
                smartCtx.context !== "freetext" && (
                  <span
                    className="text-[0.5625rem] px-1.5 py-0.5 rounded bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                    style={{ fontWeight: 600 }}
                  >
                    Next: {smartContextLabel}
                  </span>
                )}
              <button
                type="button"
                onClick={closePrescriptionComposer}
                className="text-[0.625rem] text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300"
                style={{ fontWeight: 500 }}
              >
                Close
              </button>
            </div>
            <div className="p-4">
              <div className="flex items-center gap-3">
                <span
                  className="text-xl shrink-0"
                  style={{ fontWeight: 700, color: "var(--brand-primary)" }}
                >
                  Rx
                </span>
                <div className="relative flex-1 min-w-0">
                  <input
                    ref={smartInputRef}
                    value={smartInput}
                    onChange={(e) => {
                      setSmartInput(e.target.value);
                      setSmartChipIdx(0);
                    }}
                    onKeyDown={handleQuickPrescriptionKeyDown}
                    placeholder="Start typing - e.g. Para, 650mg, BD, 5 days"
                    className="w-full bg-transparent text-sm text-gray-900 dark:text-white placeholder:text-gray-300 dark:placeholder:text-zinc-600 outline-none relative z-10"
                  />
                  {smartGhostText && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 text-sm text-gray-300 dark:text-zinc-600 pointer-events-none whitespace-nowrap z-0">
                      <span className="invisible">{smartInput}</span>
                      <span>{smartGhostText}</span>
                    </span>
                  )}
                </div>
                {smartInput.trim() && (
                  <button
                    type="button"
                    onClick={addQuickPrescription}
                    className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs text-white transition-colors"
                    style={{
                      backgroundColor: "var(--brand-primary)",
                      fontWeight: 500,
                    }}
                  >
                    <CornerDownLeft className="w-3.5 h-3.5" />
                    Add
                  </button>
                )}
              </div>
              {smartChips.length > 0 && (
                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-zinc-800">
                  <div className="flex items-center gap-1.5 mb-2">
                    <span
                      className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider"
                      style={{ fontWeight: 600 }}
                    >
                      {smartContextLabel}
                    </span>
                    <span className="text-[0.5625rem] text-gray-300 dark:text-zinc-600">
                      Tab to accept
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {smartChips.map((chip, idx) => {
                      const isSelected = idx === smartChipIdx;
                      return (
                        <button
                          key={`${chip}-${idx}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            acceptSmartChip(chip);
                          }}
                          className={`px-2.5 py-1 rounded-md text-xs transition-all border ${
                            isSelected
                              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] dark:text-[#5bc0eb]"
                              : "border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-gray-600 dark:text-zinc-300"
                          }`}
                          style={{ fontWeight: isSelected ? 600 : 400 }}
                        >
                          {chip}
                          {smartCtx.context === "frequency" &&
                            freqMap[chip] && (
                              <span className="text-[0.5625rem] text-gray-400 dark:text-zinc-500 ml-1">
                                ({freqMap[chip]})
                              </span>
                            )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

      {!isPrescriptionDetailLoading && prescriptionComposerMode === "ai" && (
        <div className="mb-3 space-y-3">
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 dark:border-zinc-800">
              <Brain
                className="w-4 h-4"
                style={{ color: "var(--brand-primary)" }}
              />
              <div className="flex-1 min-w-0">
                <span
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  AI Scribe
                </span>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                  Record doctor-patient conversation, then accept AI
                  suggestions.
                </p>
              </div>
              {currentAiState && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsAiRequestPayloadOpen(true)}
                  className="h-7 text-[0.6875rem] gap-1.5"
                >
                  <Eye className="w-3.5 h-3.5" />
                  AI Payload
                </Button>
              )}
              <button
                type="button"
                onClick={closePrescriptionComposer}
                className="text-[0.625rem] text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300"
                style={{ fontWeight: 500 }}
              >
                Close
              </button>
            </div>

            <div className="p-4">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() =>
                    aiSession.isRecording || aiSession.isPaused
                      ? void stopAiPrescriptionCapture()
                      : canContinueAiCapture
                        ? void continueAiPrescriptionCapture()
                        : void startAiPrescriptionCapture()
                  }
                  disabled={aiSession.isProcessing}
                  className={`w-14 h-14 rounded-full flex items-center justify-center transition-all shrink-0 ${
                    aiSession.isRecording || aiSession.isPaused
                      ? "bg-red-500 hover:bg-red-600"
                      : aiSession.isProcessing
                        ? "bg-gray-200 dark:bg-zinc-700 cursor-not-allowed"
                        : "hover:opacity-90"
                  }`}
                  style={
                    !aiSession.isRecording &&
                    !aiSession.isPaused &&
                    !aiSession.isProcessing
                      ? { backgroundColor: "var(--brand-primary)" }
                      : undefined
                  }
                >
                  {aiSession.isRecording || aiSession.isPaused ? (
                    <MicOff className="w-5 h-5 text-white" />
                  ) : aiSession.isProcessing ? (
                    <RefreshCw className="w-5 h-5 text-gray-400 dark:text-zinc-500 animate-spin" />
                  ) : (
                    <Mic className="w-5 h-5 text-white" />
                  )}
                </button>

                <div className="flex-1 min-w-0">
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {aiSession.isRecording ? (
                      "Recording consultation..."
                    ) : aiSession.isPaused ? (
                      "Recording paused"
                    ) : aiSession.isProcessing ? (
                      <AiAnalyzingStatus />
                    ) : canContinueAiCapture ? (
                      "Ready to continue"
                    ) : (
                      "Ready to record"
                    )}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                    {aiSession.isRecording
                      ? "Speak naturally. Pause if needed, or stop to generate the prescription. Recording continues while this tab is in the background on supported desktop browsers."
                      : aiSession.isPaused
                        ? "Continue to keep adding to the same recording, or stop to process it."
                        : aiSession.isProcessing
                          ? "Extracting medications, dosages, and instructions"
                          : canContinueAiCapture
                            ? "You can continue the same consultation, clear and start a fresh recording, replay the latest saved audio, or retry processing it."
                            : "Click the mic and begin the consultation"}
                  </p>
                  {aiBackgroundMessage && (
                    <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                      {aiBackgroundMessage}
                    </p>
                  )}
                  {aiSession.errorMessage && (
                    <p className="text-xs text-red-500 mt-2">
                      {aiSession.errorMessage}
                    </p>
                  )}
                  <input
                    ref={aiAudioUploadInputRef}
                    type="file"
                    accept="audio/*,video/webm"
                    className="hidden"
                    onChange={uploadAiPrescriptionAudio}
                  />
                  {(aiSession.isRecording || aiSession.isPaused) && (
                    <div className="mt-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          aiSession.isPaused
                            ? void resumeAiPrescriptionCapture()
                            : void pauseAiPrescriptionCapture()
                        }
                        className="h-8 text-xs gap-1.5"
                      >
                        {aiSession.isPaused ? (
                          <Play className="w-3.5 h-3.5" />
                        ) : (
                          <Pause className="w-3.5 h-3.5" />
                        )}
                        {aiSession.isPaused ? "Continue" : "Pause"}
                      </Button>
                    </div>
                  )}
                  {!aiSession.isRecording &&
                    !aiSession.isPaused &&
                    !aiSession.isProcessing &&
                    (canContinueAiCapture ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void continueAiPrescriptionCapture()}
                          className="h-8 text-xs gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Continue Recording
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            void clearAndStartNewAiPrescriptionCapture()
                          }
                          className="h-8 text-xs gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Clear & Start New
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            aiAudioUploadInputRef.current?.click()
                          }
                          className="h-8 text-xs gap-1.5"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Upload Audio
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void retryAiPrescriptionCapture()}
                          className="h-8 text-xs gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Retry Processing
                        </Button>
                        {aiPlaybackRecording?.url && (
                          <audio
                            controls
                            src={aiPlaybackRecording.url}
                            className="h-8"
                          />
                        )}
                      </div>
                    ) : (
                      <div className="mt-3">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            aiAudioUploadInputRef.current?.click()
                          }
                          className="h-8 text-xs gap-1.5"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Upload Audio
                        </Button>
                      </div>
                    ))}
                  {aiSession.isRecording && (
                    <div className="mt-3">
                      <div className="relative h-[84px] rounded-lg border border-gray-200 dark:border-zinc-800 bg-[linear-gradient(180deg,color-mix(in srgb, var(--brand-primary) 8%, transparent),color-mix(in srgb, var(--brand-primary) 2%, transparent))] dark:bg-[linear-gradient(180deg,color-mix(in srgb, var(--brand-primary) 14.0%, transparent),color-mix(in srgb, var(--brand-primary) 4%, transparent))] px-2 py-2 overflow-hidden">
                        <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-gray-200 dark:border-zinc-800" />
                        <div
                          className="relative z-10 h-full w-full"
                          aria-label="Live microphone waveform"
                        >
                          <VoiceVisualizer
                            controls={aiVoiceVisualizer}
                            width="100%"
                            height={68}
                            onlyRecording
                            isControlPanelShown={false}
                            isDefaultUIShown={false}
                            isProgressIndicatorShown={false}
                            isProgressIndicatorOnHoverShown={false}
                            isAudioProcessingTextShown={false}
                            animateCurrentPick
                            backgroundColor="transparent"
                            mainBarColor="#915287"
                            secondaryBarColor="rgba(148, 163, 184, 0.38)"
                            barWidth={2}
                            gap={2}
                            rounded={4}
                            mainContainerClassName="h-full w-full"
                            canvasContainerClassName="h-full w-full"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {(aiSession.isRecording || aiSession.isPaused) && (
                  <div
                    className="text-xs text-red-500 tabular-nums"
                    style={{ fontWeight: 600 }}
                  >
                    {formatElapsedTime(aiSession.elapsedSeconds)}
                  </div>
                )}
              </div>
            </div>

            {aiSession.displayEntries.length > 0 && (
              <div className="border-t border-gray-100 dark:border-zinc-800">
                <div className="flex items-center gap-2 px-4 py-2.5 bg-gray-50/80 dark:bg-zinc-900/40">
                  <span
                    className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                    style={{ fontWeight: 600 }}
                  >
                    Live Transcript
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={aiSession.swapSpeakers}
                    className="ml-auto h-7 text-[0.6875rem] gap-1.5"
                  >
                    <RefreshCw className="w-3 h-3" />
                    {aiSession.isSpeakerMapSwapped
                      ? "Patient -> Doctor"
                      : "Doctor -> Patient"}
                  </Button>
                </div>
                <div className="px-4 py-3 max-h-48 overflow-y-auto space-y-2">
                  {aiSession.displayEntries.map((entry) => {
                    const isDoctor = entry.role === "Doctor";
                    return (
                      <div
                        key={entry.id}
                        className={`flex items-start gap-2.5 ${isDoctor ? "" : "pl-5"}`}
                      >
                        <span
                          className={`text-[0.625rem] px-1.5 py-0.5 rounded shrink-0 mt-0.5 ${
                            isDoctor
                              ? "text-white"
                              : "bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400"
                          }`}
                          style={{
                            fontWeight: 600,
                            ...(isDoctor
                              ? { backgroundColor: "var(--brand-primary)" }
                              : {}),
                          }}
                        >
                          {isDoctor ? "Dr" : "Pt"}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-gray-700 dark:text-zinc-300">
                            {entry.text}
                          </p>
                          {!entry.isFinal && (
                            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 italic">
                              Listening...
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {aiSession.suggestions.length > 0 && (
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 dark:border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Pill
                    className="w-3.5 h-3.5"
                    style={{ color: "var(--brand-primary)" }}
                  />
                  <span
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    AI Suggestions
                  </span>
                  <Badge variant="outline" className="text-xs px-1.5 py-0">
                    {aiSession.suggestions.length}
                  </Badge>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={acceptAllAiSuggestions}
                  className="text-xs h-7 gap-1.5"
                >
                  <CheckCircle className="w-3.5 h-3.5" />
                  Accept All
                </Button>
              </div>
              <div className="divide-y divide-gray-50 dark:divide-zinc-800/50">
                {aiSession.suggestions.map((rx) => (
                  <div
                    key={rx.id}
                    className="flex items-center gap-3 px-4 py-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className="text-sm text-gray-900 dark:text-white"
                          style={{ fontWeight: 600 }}
                        >
                          {rx.medication}
                        </span>
                        {rx.dosage && (
                          <span className="text-sm text-gray-600 dark:text-zinc-300">
                            {rx.dosage}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-xs text-gray-400 dark:text-zinc-500 flex-wrap">
                        <span>{rx.frequency || "Frequency pending"}</span>
                        {rx.duration && <span>{rx.duration}</span>}
                        {rx.instructions && (
                          <span className="italic">{rx.instructions}</span>
                        )}
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => acceptAiSuggestion(rx)}
                      className="text-xs h-7 gap-1 shrink-0"
                    >
                      <Plus className="w-3 h-3" />
                      Accept
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {!isPrescriptionDetailLoading && (
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Brain
              className="w-3.5 h-3.5"
              style={{ color: "var(--brand-primary)" }}
            />
            <span
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              AI Prescriptions
            </span>
            <Badge variant="outline" className="text-xs px-1.5 py-0 ml-auto">
              {aiSmartPrescriptions.length}
            </Badge>
          </div>
          {aiSmartPrescriptions.length === 0 ? (
            <p className="text-xs text-gray-400 dark:text-zinc-500">
              No AI medications yet - use AI mode above.
            </p>
          ) : (
            <Reorder.Group
              as="div"
              axis="y"
              values={aiSmartPrescriptions}
              onReorder={(order) =>
                reorderPrescriptionsInGroup(order, isAiSmartRx)
              }
              className="space-y-3"
            >
              {aiSmartPrescriptions.map((rx, idx) => (
                <DraggableRxCard key={rx.id} value={rx}>
                  {renderRxCard(
                    rx,
                    idx,
                    {
                      onMoveUp: () =>
                        movePrescriptionInGroup(rx.id, "up", isAiSmartRx),
                      onMoveDown: () =>
                        movePrescriptionInGroup(rx.id, "down", isAiSmartRx),
                      canMoveUp: idx > 0,
                      canMoveDown: idx < aiSmartPrescriptions.length - 1,
                    },
                    () => moveAiSmartToManual([rx.id]),
                  )}
                </DraggableRxCard>
              ))}
            </Reorder.Group>
          )}
          {aiSmartPrescriptions.length > 0 ? (
            <div className="flex justify-end border-t border-gray-100 pt-2.5 dark:border-zinc-900">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-[0.6875rem]"
                onClick={() =>
                  moveAiSmartToManual(aiSmartPrescriptions.map((rx) => rx.id))
                }
                title="Add all these medications to the prescription"
              >
                <PlusCircle className="mr-1.5 h-3 w-3" />
                Add all
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {isPatientSidebarLoading ? <PatientSidebarSkeleton /> : null}

      {!isPatientSidebarLoading ? (
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-4 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h4
                className="text-xs text-gray-500 dark:text-zinc-500 uppercase tracking-wider"
                style={{ fontWeight: 600 }}
              >
                Patient Snapshot
              </h4>
              <p
                className="mt-1 text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                {patientSidebarSummary?.patientName ?? consultation.patientName}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                {patientSidebarSummary?.patientNumber ??
                  consultation.patientCode}{" "}
                | {patientSidebarSummary?.age ?? consultation.patientAge}Y /{" "}
                {patientSidebarSummary?.gender ?? consultation.patientGender}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {patientSidebarSummary?.bloodGroup ? (
                <Badge
                  variant="outline"
                  className="text-xs px-1.5 py-0 border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 bg-red-500/10"
                >
                  <Droplets className="mr-1 h-3 w-3" />
                  {patientSidebarSummary.bloodGroup}
                </Badge>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0 text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-200"
                onClick={() =>
                  openPatientDetail(
                    consultation.patientId,
                    consultation.patientName,
                  )
                }
                title="View Full Patient Record"
              >
                <Eye className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {currentPatientJourneyItem ? (
            <div className="rounded-md border border-gray-100 bg-gray-50/70 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/40">
              <div className="flex flex-wrap items-center gap-2">
                <PatientSidebarStatusBadge
                  status={currentPatientJourneyItem.status}
                />
                {currentPatientJourneyItem.tokenNumber ? (
                  <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0">
                    <Hash className="mr-1 h-2.5 w-2.5" />
                    {currentPatientJourneyItem.tokenNumber}
                  </Badge>
                ) : null}
              </div>
              <p className="mt-2 text-xs text-gray-700 dark:text-zinc-300">
                {currentPatientJourneyItem.doctorName} •{" "}
                {currentPatientJourneyItem.departmentName}
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                {currentPatientJourneyItem.visitType} •{" "}
                {currentPatientJourneyItem.mode} •{" "}
                {formatPatientSidebarTimeRange(
                  currentPatientJourneyItem.startTime,
                  currentPatientJourneyItem.endTime,
                )}
              </p>
            </div>
          ) : null}

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Last Visit
              </span>
              <span
                className="text-xs text-gray-700 dark:text-zinc-300"
                style={{ fontWeight: 500 }}
              >
                {formatPatientSidebarDate(
                  patientSidebarSummary?.lastVisit ?? null,
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Next Booking
              </span>
              <span
                className="text-xs text-gray-700 dark:text-zinc-300"
                style={{ fontWeight: 500 }}
              >
                {formatPatientSidebarDate(
                  patientSidebarSummary?.nextBooking ?? null,
                )}
              </span>
            </div>
            {/* The follow-up the doctor set on this visit - only when set.
                Next Booking above is simply the patient's next appointment
                after this one (27-10-2026). */}
            {followUpDate ? (
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  Follow-Up
                </span>
                <span
                  className="text-xs text-gray-700 dark:text-zinc-300"
                  style={{ fontWeight: 500 }}
                >
                  {formatPatientSidebarDate(followUpDate)}
                </span>
              </div>
            ) : null}
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Total Visits
              </span>
              <span
                className="text-xs text-gray-700 dark:text-zinc-300"
                style={{ fontWeight: 500 }}
              >
                {patientSidebarSummary?.totalVisits ?? 0}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Current Branch
              </span>
              <span
                className="inline-flex items-center gap-1 text-xs text-gray-700 dark:text-zinc-300"
                style={{ fontWeight: 500 }}
              >
                <MapPin className="h-3 w-3" />
                {consultation.branch.replace("Klinivate ", "")}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Allergies
              </p>
            </div>
            {snapshotAllergies.length ? (
              <div className="flex flex-wrap gap-1.5">
                {snapshotAllergies.map((allergy) => (
                  <Badge
                    key={allergy}
                    variant="outline"
                    className="text-[0.625rem] px-1.5 py-0 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400 bg-amber-500/10"
                  >
                    {allergy}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-xs text-gray-400 dark:text-zinc-500">
                No known allergies
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <FileText className="h-3.5 w-3.5 text-gray-400 dark:text-zinc-500" />
              {/* The same name as the section it is written in (27-10-2026). */}
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Observations
              </p>
            </div>
            {patientSidebarSummary?.importantNotes?.trim() ? (
              <p className="text-xs leading-relaxed text-gray-700 dark:text-zinc-300 whitespace-pre-wrap">
                {patientSidebarSummary.importantNotes}
              </p>
            ) : (
              <p className="text-xs text-gray-400 dark:text-zinc-500">
                No important notes
              </p>
            )}
          </div>

          {patientSidebarSummary?.medicalHistory.length ? (
            <div className="space-y-1.5">
              <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                Chronic Conditions
              </p>
              <div className="flex flex-wrap gap-1.5">
                {patientSidebarSummary.medicalHistory.map((item) => (
                  <Badge key={item} variant="outline" className="text-[0.625rem]">
                    {item}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {patientSidebarSummary?.currentMedications.length ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Pill
                  className="h-3.5 w-3.5"
                  style={{ color: "var(--brand-primary)" }}
                />
                <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                  Current Medications
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {patientSidebarSummary.currentMedications.map((item) => (
                  <Badge key={item} variant="outline" className="text-[0.625rem]">
                    {item}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {patientSidebarError ? (
            <p className="text-xs text-red-500 dark:text-red-400">
              {patientSidebarError}
            </p>
          ) : null}
        </div>
      ) : null}

      {!isPatientSidebarLoading ? (
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-4 space-y-4">
          {/* No "Patient Journey" heading above it: the Full Patient Data
              card says what it holds (removed 27-10-2026). */}
          <div className="rounded-lg border border-gray-200 bg-gray-50/60 dark:border-zinc-800 dark:bg-zinc-900/30">
            <div className="px-4 pt-3">
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 600 }}
              >
                Full Patient Data
              </p>
            </div>

            <div className="p-3">
              <Tabs
                value={activePatientJourneySection}
                onValueChange={(value) =>
                  setActivePatientJourneySection(
                    value as PatientJourneySectionId,
                  )
                }
                className="w-full"
              >
                {/* Tinted in the clinic's colour, the open tab solid, so the
                    tabs read as tabs (27-10-2026). */}
                {/* Two even rows of three: six labels in one row overflowed
                    their columns and the open tab ran into the edge. */}
                <TabsList className="grid h-auto w-full grid-cols-3 gap-1 bg-[color-mix(in_srgb,var(--brand-primary)_12%,transparent)] p-1.5">
                  {patientJourneySections.map((section) => (
                    <TabsTrigger
                      key={section.id}
                      value={section.id}
                      className="h-7 px-2 text-[0.6875rem] text-gray-700 hover:text-[var(--brand-primary)] dark:text-zinc-300 data-[state=active]:bg-[var(--brand-primary)] data-[state=active]:text-white data-[state=active]:shadow-sm dark:data-[state=active]:bg-[var(--brand-primary)] dark:data-[state=active]:text-white"
                      style={{ fontWeight: 600 }}
                    >
                      {section.label}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {patientJourneySections.map((section) => (
                  <TabsContent
                    key={section.id}
                    value={section.id}
                    // A little room at both sides, so the cards do not run
                    // to the panel's edge.
                    className="mt-3 px-1"
                  >
                    {section.id === "ai-summaries" ? (
                      <ClinicalSummaryPanel
                        consultationId={consultation.id}
                        prescriptions={patientJourneyData.prescriptions}
                        notes={patientJourneyData.notes}
                        labOrders={patientJourneyData["lab-orders"]}
                        procedures={patientJourneyData.procedures}
                        procedureNotes={patientProcedureNotes}
                        // The Observations as written here, once loaded.
                        importantNotes={
                          hasLoadedPatientNotes
                            ? patientNotes
                            : (patientSidebarSummary?.importantNotes ?? null)
                        }
                        consultationDate={consultation.date}
                        thisVisit={thisVisitSummary}
                      />
                    ) : (
                      <PatientJourneySectionSummary
                        consultationId={consultation.id}
                        section={section.id}
                      />
                    )}
                    <PatientJourneyFullDataList
                      section={section.id}
                      state={patientJourneyData[section.id]}
                      observations={patientNotes}
                      consultationDate={consultation.date}
                      consultationId={consultation.id}
                      currentVisitNote={currentVisitNote}
                      leadingContent={
                        section.id === "procedures" &&
                        (plannedProcedures.length > 0 ||
                          procedureInstructions.trim().length > 0 ||
                          earlierProcedureNotes.length > 0) ? (
                          <div className="mb-2 space-y-2">
                            {plannedProcedures.length > 0 ||
                            procedureInstructions.trim().length > 0 ? (
                              <ProcedureNoteCard
                                label="This visit"
                                procedures={plannedProcedures}
                                instructions={procedureInstructions}
                              />
                            ) : null}
                            {earlierProcedureNotes.length > 0 ? (
                              <p className="pt-1 text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
                                Past visits
                              </p>
                            ) : null}
                            {earlierProcedureNotes.map((note) => (
                              <ProcedureNoteCard
                                key={note.appointmentId}
                                label={`${formatPatientSidebarDate(
                                  note.consultationDate,
                                )} · ${note.doctorName}`}
                                procedures={note.plannedProcedures}
                                instructions={note.procedureInstructions ?? ""}
                              />
                            ))}
                          </div>
                        ) : section.id === "lab-orders" ? (
                          // Reports from outside labs, beside the clinic's own.
                          <OutsideLabReports patientId={consultation.patientId} />
                        ) : section.id === "prescriptions" &&
                          externalPrescriptions.length > 0 ? (
                          <div className="mb-2 rounded-md border border-gray-200 bg-gray-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-900/30">
                            <p className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                              Uploaded prescriptions
                            </p>
                            <div className="mt-1.5 space-y-1.5">
                              {externalPrescriptions.map((document) => (
                                <a
                                  key={document.id}
                                  href={document.fileUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="flex items-center gap-2 text-xs text-gray-700 hover:underline dark:text-zinc-300"
                                >
                                  <FileText className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                                  <span className="truncate">
                                    {document.title}
                                  </span>
                                </a>
                              ))}
                            </div>
                          </div>
                        ) : undefined
                      }
                      onRetry={() =>
                        loadPatientJourneySection(section.id, {
                          reset: true,
                        })
                      }
                      onLoadMore={() => loadPatientJourneySection(section.id)}
                      onCopyPrescription={
                        section.id === "prescriptions"
                          ? copyJourneyPrescriptionToManual
                          : undefined
                      }
                      prescribedMedicationNames={prescriptions.map(
                        (rx) => rx.medication,
                      )}
                    />
                  </TabsContent>
                ))}
              </Tabs>
            </div>
          </div>

          {patientSidebarError ? (
            <div className="rounded-md border border-dashed border-red-200 px-3 py-4 text-center dark:border-red-900/60">
              <p className="text-sm text-red-600 dark:text-red-400">
                Unable to load patient journey right now.
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
                {patientSidebarError}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
  const consultationSectionNodes: Record<string, React.ReactNode> = {
    chiefComplaint: (
      <SectionCard
        icon={FileText}
        title="Chief Complaint"
        containerClassName={`overflow-visible relative ${
          showChiefComplaintSuggestions ? "z-50" : "z-10"
        }`}
      >
        <div className="relative">
          <Textarea
            placeholder="Describe the patient's chief complaint..."
            value={chiefComplaint}
            onChange={(e) => {
              setChiefComplaint(e.target.value);
              setShowChiefComplaintSuggestions(true);
            }}
            onFocus={() => setShowChiefComplaintSuggestions(true)}
            onBlur={() =>
              setTimeout(() => setShowChiefComplaintSuggestions(false), 200)
            }
            className="text-sm min-h-[60px]"
          />
          {showChiefComplaintSuggestions &&
            (isChiefComplaintSuggestionsLoading ||
              filteredChiefComplaintSuggestions.length > 0) && (
              <div className="absolute top-full left-0 right-0 mt-1 z-50 max-h-48 overflow-y-auto rounded-md border border-gray-200 bg-white shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
                {isChiefComplaintSuggestionsLoading ? (
                  <div className="px-3 py-2 text-sm text-gray-500 dark:text-zinc-400">
                    Loading chief complaint suggestions...
                  </div>
                ) : (
                  filteredChiefComplaintSuggestions.map((item) => (
                    <button
                      key={item.name}
                      type="button"
                      className="flex w-full items-start gap-2 border-b border-gray-100 px-3 py-2 text-left text-sm last:border-b-0 hover:bg-gray-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        addChiefComplaintSuggestion(item.name);
                      }}
                    >
                      <div className="min-w-0">
                        <p className="text-gray-900 dark:text-white">
                          {item.name}
                        </p>
                        {item.description ? (
                          <p className="text-xs text-gray-500 dark:text-zinc-400">
                            {item.description}
                          </p>
                        ) : null}
                      </div>
                    </button>
                  ))
                )}
              </div>
            )}
        </div>
        <p className="mt-2 text-xs text-gray-500 dark:text-zinc-400">
          Medical Masters suggestions appear as you type. Click to insert as
          comma-separated chief complaints.
        </p>
        {appointmentComments ? (
          <div className="mt-3 rounded-lg border border-dashed border-gray-200 bg-gray-50 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900/40">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-wider text-gray-500 dark:text-zinc-400">
              Appointment comments
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-gray-700 dark:text-zinc-300">
              {appointmentComments}
            </p>
          </div>
        ) : null}
      </SectionCard>
    ),
    symptoms: (
      <SectionCard
        icon={Activity}
        title={`Symptoms (${symptoms.length})`}
        containerClassName={`overflow-visible relative ${
          showSymptomSuggestions ? "z-50" : "z-10"
        }`}
      >
        <ConsultationSymptomsTable
          value={symptoms}
          onChange={setSymptoms}
          query={symptomSearch}
          onQueryChange={setSymptomSearch}
          onSearchOpen={() => setShowSymptomSuggestions(true)}
          suggestions={filteredSymptomSuggestions}
          isLoading={isSymptomSuggestionsLoading}
          onAdd={addSymptom}
        />
      </SectionCard>
    ),
    allergies: (
      <SectionCard
        icon={AlertTriangle}
        title={`Allergies (${allergies.length})`}
        containerClassName={`overflow-visible relative ${
          showAllergySuggestions ? "z-50" : "z-10"
        }`}
      >
        <MedicalMasterChipInput
          items={allergies}
          searchValue={allergySearch}
          onSearchChange={setAllergySearch}
          onAddItem={addAllergy}
          onRemoveItem={removeAllergy}
          placeholder="Search allergies..."
          suggestions={filteredAllergySuggestions}
          showSuggestions={showAllergySuggestions}
          setShowSuggestions={setShowAllergySuggestions}
          isLoading={isAllergySuggestionsLoading}
          emptyState="No allergy matches found. Press Enter to add custom text."
        />
      </SectionCard>
    ),
    notes: (
      <SectionCard icon={PenLine} title="Observations">
        <p className="mb-2 text-xs text-gray-500 dark:text-zinc-400">
          Persistent note about this patient. Saved to the patient&apos;s record
          and shown under &quot;Observations&quot; in the snapshot on every
          visit.
        </p>
        <Textarea
          placeholder="Add an important note about this patient (preferences, alerts, context for future visits)..."
          value={patientNotes}
          onChange={(event) => setPatientNotes(event.target.value)}
          className="text-sm min-h-[100px]"
        />
        <div className="mt-2 flex justify-end">
          <AutosaveIndicator
            status={patientNotesAutosave.status}
            error={patientNotesAutosave.error}
          />
        </div>
      </SectionCard>
    ),
    clinicalNotes: (
      <SectionCard icon={Stethoscope} title="Clinical Notes & Examination">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList className="grid grid-cols-3 h-8 mb-3 bg-gray-100 dark:bg-zinc-900">
            <TabsTrigger value="notes" className="text-xs h-7">
              Clinical Notes
            </TabsTrigger>
            <TabsTrigger value="examination" className="text-xs h-7">
              Examination
            </TabsTrigger>
            <TabsTrigger value="advice" className="text-xs h-7">
              Advice
            </TabsTrigger>
          </TabsList>
          <TabsContent value="notes" className="mt-0">
            <Textarea
              placeholder="Document clinical notes, observations, and patient history discussion..."
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
              className="text-sm min-h-[100px]"
            />
          </TabsContent>
          <TabsContent value="examination" className="mt-0">
            <Textarea
              placeholder="Document physical examination findings - general appearance, systemic examination, local examination..."
              value={examination}
              onChange={(e) => setExamination(e.target.value)}
              className="text-sm min-h-[100px]"
            />
          </TabsContent>
          {/* Sits beside the notes because it is written at the same moment,
              but it is not the same thing: clinical notes are the record, this
              is what the patient is told and it prints on their prescription.
              Said on the tab so nobody has to learn the difference twice. */}
          <TabsContent value="advice" className="mt-0">
            <Textarea
              placeholder="Advice for the patient - diet, activity, wound care, warning signs, when to return..."
              value={advice}
              onChange={(e) => setAdvice(e.target.value)}
              className="text-sm min-h-[100px]"
            />
            <p className="mt-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              Printed on the patient&apos;s prescription.
            </p>
          </TabsContent>
        </Tabs>
      </SectionCard>
    ),
    doctorNote: (
      <SectionCard icon={Lock} title="Doctor Note">
        {/* Said plainly and permanently, because the whole value of this
            section is that the doctor can trust it. */}
        <p className="mb-3 flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Private to you. Never shown to the patient — not in the portal, the
          prescription or any report.
        </p>

        <div className="flex flex-col gap-2">
          {doctorNoteItems.map((item, index) => (
            <div key={index} className="flex items-start gap-2">
              <span
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gray-400 dark:bg-zinc-500"
                aria-hidden="true"
              />
              <Textarea
                value={item}
                onChange={(event) =>
                  setDoctorNoteItems((current) =>
                    current.map((entry, position) =>
                      position === index ? event.target.value : entry,
                    ),
                  )
                }
                onKeyDown={(event) => {
                  // Enter starts the next point, the way a bulleted list behaves.
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    setDoctorNoteItems((current) => [
                      ...current.slice(0, index + 1),
                      "",
                      ...current.slice(index + 1),
                    ]);
                  }
                }}
                rows={1}
                placeholder="Add a point…"
                aria-label={`Doctor note point ${index + 1}`}
                className="min-h-[36px] resize-none py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={() =>
                  setDoctorNoteItems((current) =>
                    current.length === 1
                      ? [""]
                      : current.filter((_, position) => position !== index),
                  )
                }
                aria-label={`Remove point ${index + 1}`}
                title="Remove point"
                className="mt-1.5 text-gray-400 hover:text-red-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              onClick={() =>
                setDoctorNoteItems((current) => [...current, ""])
              }
            >
              <Plus className="h-3.5 w-3.5" />
              Add point
            </Button>

            <Select
              value=""
              onValueChange={(value) =>
                setDoctorNoteSharedWith((current) =>
                  current.includes(value) ? current : [...current, value],
                )
              }
              disabled={shareableDoctors.length === 0}
            >
              <SelectTrigger
                aria-label="Share this note with a colleague"
                className="h-8 w-[210px] text-xs"
              >
                <SelectValue
                  placeholder={
                    shareableDoctors.length === 0
                      ? "No other doctors"
                      : "+ Share with a doctor"
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {shareableDoctors
                  .filter(
                    (doctor) => !doctorNoteSharedWith.includes(doctor.id),
                  )
                  .map((doctor) => (
                    <SelectItem key={doctor.id} value={doctor.id}>
                      {doctor.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>

            <AutosaveIndicator
              status={doctorNoteAutosave.status}
              error={doctorNoteAutosave.error}
            />
          </div>

          {doctorNoteSharedWith.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Shared with:
              </span>
              {doctorNoteSharedWith.map((doctorId) => {
                const doctor = shareableDoctors.find(
                  (entry) => entry.id === doctorId,
                );
                return (
                  <span
                    key={doctorId}
                    className="flex items-center gap-1 rounded-md border border-gray-200 px-2 py-0.5 text-xs text-gray-700 dark:border-zinc-700 dark:text-zinc-300"
                  >
                    {doctor?.name ?? "Doctor"}
                    <button
                      type="button"
                      onClick={() =>
                        setDoctorNoteSharedWith((current) =>
                          current.filter((entry) => entry !== doctorId),
                        )
                      }
                      aria-label={`Stop sharing with ${doctor?.name ?? "this doctor"}`}
                      className="text-gray-400 hover:text-red-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>
      </SectionCard>
    ),
    diagnosisGrading: (
      <SectionCard icon={Activity} title="Diagnosis Grading">
        <DiagnosisGradingPanel
          appointmentId={consultation.id}
          diagnoses={diagnoses.map((item) => ({
            id: item.id,
            code: item.code,
            description: item.description,
            category: item.category,
            severeByDefinition: item.severeByDefinition,
          }))}
          onExaminationNote={(note) => {
            if (!note) return;
            // Appended rather than replacing: a doctor may already have typed
            // findings the grading does not cover.
            setExamination((current) =>
              current.trim() ? `${current.trim()}

${note}` : note,
            );
            setActiveTab("examination");
          }}
        />
      </SectionCard>
    ),
    diagnosis: (
      <SectionCard
        icon={AlertTriangle}
        title={`Diagnosis (${diagnoses.length})`}
        containerClassName={`overflow-visible relative ${
          showDiagSuggestions ? "z-50" : "z-10"
        }`}
      >
        {diagnoses.length > 0 && (
          <div className="space-y-2 mb-3">
            {diagnoses.map((d) => (
              <div
                key={d.id}
                className="flex items-center justify-between p-2.5 rounded-md border border-gray-100 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/30"
              >
                <div className="flex items-center gap-2.5">
                  <Badge
                    variant="outline"
                    className="text-[0.625rem] px-1.5 py-0"
                    style={
                      d.type === "Primary"
                        ? {
                            borderColor: "var(--brand-primary)",
                            color: "var(--brand-primary)",
                            backgroundColor: "color-mix(in srgb, var(--brand-primary) 10%, transparent)",
                          }
                        : undefined
                    }
                  >
                    {d.type}
                  </Badge>
                  <div>
                    <span
                      className="text-sm text-gray-900 dark:text-white"
                      style={{ fontWeight: 500 }}
                    >
                      {d.description}
                    </span>
                    <span className="text-xs text-gray-400 dark:text-zinc-500 ml-2">
                      ({d.code})
                    </span>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-gray-400 hover:text-red-500"
                  onClick={() => removeDiagnosis(d.id)}
                >
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="relative">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
            <Input
              placeholder="Search ICD-10 codes... (e.g. I10, Hypertension)"
              value={diagSearch}
              onChange={(e) => {
                setDiagSearch(e.target.value);
                setShowDiagSuggestions(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && filteredIcdCodes.length > 0) {
                  event.preventDefault();
                  const firstSuggestion = filteredIcdCodes[0];
                  addDiagnosis(
                    firstSuggestion.code,
                    firstSuggestion.description,
                    {
                      category: firstSuggestion.category,
                      severeByDefinition: firstSuggestion.severeByDefinition,
                    },
                  );
                }
              }}
              onFocus={() => setShowDiagSuggestions(true)}
              onBlur={() =>
                setTimeout(() => setShowDiagSuggestions(false), 200)
              }
              className="h-8 text-sm pl-8"
            />
          </div>
          {showDiagSuggestions &&
            (isDiagnosisSuggestionsLoading || filteredIcdCodes.length > 0) && (
              <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-md shadow-lg z-50 max-h-48 overflow-y-auto">
                {isDiagnosisSuggestionsLoading ? (
                  <div className="px-3 py-2 text-sm text-gray-500 dark:text-zinc-400">
                    Loading diagnosis suggestions...
                  </div>
                ) : (
                  filteredIcdCodes.map((c) => (
                    <button
                      key={diagnosisKey(c)}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 dark:hover:bg-zinc-900 flex items-center gap-2 border-b border-gray-100 dark:border-zinc-800 last:border-b-0"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        addDiagnosis(c.code, c.description, {
                          category: c.category,
                          severeByDefinition: c.severeByDefinition,
                        });
                      }}
                    >
                      <Badge
                        variant="outline"
                        className="text-[0.625rem] px-1.5 py-0 shrink-0 border-gray-300 dark:border-zinc-700"
                      >
                        {c.code}
                      </Badge>
                      <span className="text-gray-700 dark:text-zinc-300">
                        {c.description}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
        </div>
      </SectionCard>
    ),
    prescriptions: (
      <SectionCard
        icon={Pill}
        title={`Prescriptions (${manualPrescriptions.length})`}
        openSignal={prescriptionsOpenSignal}
        actions={
          <>
            <PrescriptionTemplateMenu
              templates={prescriptionTemplates.templates}
              isLoading={prescriptionTemplates.isLoading}
              loadError={prescriptionTemplates.loadError}
              onApply={applyPrescriptionTemplate}
              disabled={isPrescriptionDetailLoading}
            />
          </>
        }
      >
        {!isPrescriptionDetailLoading ? (
          <PrescriptionTemplateSuggestion
            templates={prescriptionTemplates.templates}
            diagnoses={templateDiagnoses}
            appliedIds={appliedTemplateIds}
            dismissed={isTemplateSuggestionDismissed}
            onApply={applyPrescriptionTemplate}
            onDismiss={() => setIsTemplateSuggestionDismissed(true)}
          />
        ) : null}
        {isPrescriptionDetailLoading ? <PrescriptionComposerSkeleton /> : null}

        {!isPrescriptionDetailLoading ? (
          <ManualPrescriptionTable
            rows={manualPrescriptions}
            findMedicine={findRowMedicine}
            onUpdate={(id, field, value) => updatePrescription(id, field, value)}
            onRemove={removePrescription}
            onReorder={(order) =>
              reorderPrescriptionsInGroup(order as PrescriptionItem[], isManualRx)
            }
            query={rxTableQuery}
            onQueryChange={changeRxTableQuery}
            suggestions={rxTableSuggestions}
            onPickMedicine={(medicine) => {
              const id = appendManualRow({
                medication: medicine.name,
                medicineId: medicine.id,
                type: medicine.type,
              });
              dosingSuggestions.suggestFor(id, {
                name: medicine.name,
                medicineId: medicine.id,
                type: medicine.type,
                genericName: medicine.genericName,
                strength: medicine.strengths?.[0] || medicine.strength,
              });
            }}
            onAddByName={(name) => {
              const id = appendManualRow({ medication: name });
              dosingSuggestions.suggestFor(id, { name });
            }}
            dosingHints={dosingSuggestions.hints}
          />
        ) : null}

        {/* Under the medicine list because that is what it qualifies: how to
            take everything above it. Per-medicine instructions stay on each Rx
            row; this is written once for the whole sheet. */}
        <div className="mt-3 border-t border-gray-100 pt-3 dark:border-zinc-800">
          <p
            className="text-xs text-gray-700 dark:text-zinc-300"
            style={{ fontWeight: 600 }}
          >
            General Instructions
          </p>
          <Textarea
            placeholder="Instructions for the whole prescription - take after food, complete the full course, do not skip doses..."
            value={generalInstructions}
            onChange={(e) => setGeneralInstructions(e.target.value)}
            className="mt-2 text-sm min-h-[70px]"
          />
          <p className="mt-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-500">
            Printed under the medicine list on the patient&apos;s prescription.
          </p>
        </div>

        <div className="mt-3 border-t border-gray-100 pt-3 dark:border-zinc-800">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p
                className="text-xs text-gray-700 dark:text-zinc-300"
                style={{ fontWeight: 600 }}
              >
                Uploaded prescriptions ({thisVisitExternalPrescriptions.length})
              </p>
              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                Upload a prescription the patient brought from outside (PDF or
                image).
              </p>
            </div>
            {canUploadExternalPrescription ? (
              <label className="shrink-0">
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  className="hidden"
                  disabled={isUploadingPrescription}
                  onChange={(event) => {
                    const selected = event.target.files?.[0] ?? null;
                    event.target.value = "";
                    void handleUploadPrescription(selected);
                  }}
                />
                <span className="inline-flex h-7 cursor-pointer items-center rounded-md border border-gray-200 px-2 text-xs text-gray-700 hover:bg-gray-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900">
                  <Upload className="mr-1 h-3 w-3" />
                  {isUploadingPrescription ? "Uploading..." : "Upload"}
                </span>
              </label>
            ) : null}
          </div>
          {thisVisitExternalPrescriptions.length > 0 ? (
            <div className="mt-2 space-y-1.5">
              {thisVisitExternalPrescriptions.map((document) => (
                <a
                  key={document.id}
                  href={document.fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-md border border-gray-200 px-2 py-1.5 text-xs text-gray-700 hover:border-[var(--brand-primary)] dark:border-zinc-800 dark:text-zinc-300"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                  <span className="truncate">{document.title}</span>
                </a>
              ))}
            </div>
          ) : null}
        </div>
      </SectionCard>
    ),
    labOrders: canUseLabOrders ? (
        <SectionCard
          icon={FlaskConical}
          title={`Lab Orders (${
            (labOrderDraft?.tests.length ?? 0) +
            reportedLabOrders.reduce((sum, order) => sum + order.tests.length, 0)
          })`}
          actions={
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[0.6875rem] px-2"
              onClick={openLabOrderPanel}
              disabled={isLabOrderDataLoading}
            >
              <Plus className="w-3 h-3 mr-1" />
              {labOrderDraft ? "Edit" : reportedLabOrders.length > 0 ? "New order" : "Add"}
            </Button>
          }
        >
          {!isLabOrderDataLoading && reportedLabOrders.length > 0 ? (
            <div className="mb-3 space-y-2">
              {reportedLabOrders.map((order) => (
                <div
                  key={order.id}
                  className="p-3 rounded-md border border-gray-100 dark:border-zinc-800 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
                      {displayRef(order.id)}
                    </p>
                    <Badge variant="outline" className="text-[0.625rem] border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400">
                      {order.status}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {order.tests.map((test) => (
                      <Badge key={test.testId} variant="outline" className="text-[0.6875rem]">
                        {test.testName}
                      </Badge>
                    ))}
                  </div>
                  <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                    Reported — a retest or an extra test goes on a new order.
                  </p>
                </div>
              ))}
            </div>
          ) : null}
          {isLabOrderDataLoading ? (
            <div className="text-center py-6">
              <FlaskConical className="w-6 h-6 mx-auto text-gray-300 dark:text-zinc-700 mb-2" />
              <p className="text-xs text-gray-400 dark:text-zinc-500">
                Loading lab tests...
              </p>
            </div>
          ) : (!labOrderDraft || labOrderDraft.tests.length === 0) &&
            reportedLabOrders.length > 0 ? null : !labOrderDraft ||
            labOrderDraft.tests.length === 0 ? (
            <div className="text-center py-6">
              <FlaskConical className="w-6 h-6 mx-auto text-gray-300 dark:text-zinc-700 mb-2" />
              <p className="text-xs text-gray-400 dark:text-zinc-500">
                No lab orders added yet
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3 h-7 text-xs"
                onClick={openLabOrderPanel}
              >
                <Plus className="w-3 h-3 mr-1" />
                Add Lab Order
              </Button>
            </div>
          ) : (
            <div className="p-3 rounded-md border border-gray-100 dark:border-zinc-800 bg-gray-50/30 dark:bg-zinc-900/20 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p
                    className="text-xs text-gray-500 dark:text-zinc-400"
                    style={{ fontWeight: 600 }}
                  >
                    {labOrderDraft.labOrderId ?? "Draft Lab Order"}
                  </p>
                  <p className="mt-1 text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                    {labOrderDraft.priority} - Rs.{" "}
                    {Math.max(
                      0,
                      getConsultationLabOrderSubtotal(labOrderDraft) -
                        Number(labOrderDraft.discount ?? 0),
                    ).toLocaleString("en-IN")}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-[var(--brand-primary)]"
                    onClick={openLabOrderPanel}
                  >
                    Edit
                  </Button>
                  {!labOrderDraft.labOrderId ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-gray-400 hover:text-red-500"
                      onClick={removeUnsavedLabOrderDraft}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {labOrderDraft.tests.map((test) => (
                  <Badge
                    key={test.testId}
                    variant="outline"
                    className="text-[0.6875rem]"
                  >
                    {test.testName}
                  </Badge>
                ))}
              </div>
              {labOrderDraft.notes ? (
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {labOrderDraft.notes}
                </p>
              ) : null}
            </div>
          )}
        </SectionCard>
      ) : null,
    procedures: canUseProcedures ? (
      <SectionCard
        icon={CalendarClock}
        title={`Procedures (${advisedProcedures.length})`}
      >
        <ConsultationAdvisedProcedures
          value={advisedProcedures}
          onChange={setAdvisedProcedures}
          options={procedureOptions}
          baseDate={consultation.date}
          isLoading={isProcedureDataLoading}
        />
        {/* Cases scheduled from this visit before advising replaced the
            scheduling form here. Read-only, so they stay in view; they are
            managed on the procedures calendar. */}
        {linkedProcedures.some((procedure) => procedure.scheduledCaseId) ? (
          <div className="mt-4 border-t border-gray-100 pt-3 dark:border-zinc-800">
            <p className="mb-1.5 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
              Already scheduled from this visit
            </p>
            <ul className="space-y-1">
              {linkedProcedures
                .filter((procedure) => procedure.scheduledCaseId)
                .map((procedure) => (
                  <li
                    key={procedure.draftId}
                    className="flex items-center justify-between gap-2 text-xs text-gray-700 dark:text-zinc-300"
                  >
                    <span className="min-w-0 truncate">
                      {procedure.procedureName || "Procedure"} ·{" "}
                      {procedure.scheduledDate}
                      {procedure.scheduledTime
                        ? ` ${procedure.scheduledTime}`
                        : ""}{" "}
                      · {procedure.status}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 shrink-0 text-gray-400 hover:text-[var(--brand-primary)]"
                      aria-label={`Open scheduled ${procedure.procedureName || "procedure"}`}
                      onClick={() =>
                        navigateTo(
                          `/procedures/scheduled/${procedure.scheduledCaseId}`,
                        )
                      }
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Button>
                  </li>
                ))}
            </ul>
          </div>
        ) : null}
      </SectionCard>
    ) : null,
    followUp: (
      <SectionCard icon={CalendarClock} title="Follow-Up">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[110px_minmax(0,1fr)_190px]">
          <div>
            <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1.5 block">
              Numbers
            </Label>
            <Input
              type="number"
              min={1}
              max={52}
              inputMode="numeric"
              placeholder="e.g. 2"
              value={followUpCount}
              onChange={(e) => setFollowUpCount(e.target.value)}
              className="h-8 text-sm"
            />
          </div>
          <div>
            <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1.5 block">
              Frequency
            </Label>
            <Select
              value={followUpFrequency || undefined}
              onValueChange={(value) =>
                setFollowUpFrequency(value as AppointmentFollowUpFrequency)
              }
            >
              <SelectTrigger className="h-8 text-sm">
                <SelectValue placeholder="Select frequency" />
              </SelectTrigger>
              {/* Labelled as the unit, not the cadence: the Numbers field
                  beside it makes the phrase "2 Week", and "2 Weekly" reads as
                  a repeat schedule, which this is not. */}
              <SelectContent>
                <SelectItem value="daily">Day</SelectItem>
                <SelectItem value="weekly">Week</SelectItem>
                <SelectItem value="monthly">Month</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1.5 block">
              Follow-up date
            </Label>
            {/* Filled from Numbers × Frequency, and still editable: the
                calculation is the common case, not a cage. Once a date is
                picked by hand it is left alone — see `followUpDateTouched`. */}
            <Input
              type="date"
              value={followUpDate}
              min={todayDateKey()}
              onChange={(e) => {
                setFollowUpDateTouched(true);
                setFollowUpDate(e.target.value);
              }}
              aria-label="Follow-up date"
              aria-invalid={Boolean(followUpDateError)}
              aria-describedby={
                followUpDateError ? "follow-up-date-error" : undefined
              }
              className="h-8 text-sm [&::-webkit-calendar-picker-indicator]:ml-auto"
            />
            {followUpDateError ? (
              <p
                id="follow-up-date-error"
                role="alert"
                className="mt-1 text-xs text-red-500 dark:text-red-400"
              >
                {followUpDateError}
              </p>
            ) : null}
          </div>
        </div>
        <div className="mt-3">
          <Label className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mb-1.5 block">
            Follow-Up Notes
          </Label>
          <Input
            placeholder="e.g. Review lab results, adjust medication"
            value={followUpNotes}
            onChange={(e) => setFollowUpNotes(e.target.value)}
            className="h-8 text-sm"
          />
        </div>
        {followUpDate && (
          <div className="mt-2 p-2 rounded-md bg-gray-50 dark:bg-zinc-900/50 flex items-center gap-2">
            <CalendarClock
              className="w-3.5 h-3.5"
              style={{ color: "var(--brand-primary)" }}
            />
            <span className="text-xs text-gray-600 dark:text-zinc-400">
              Follow-up due{" "}
              <span style={{ fontWeight: 600, color: "var(--brand-primary)" }}>
                {formatFollowUpDateLabel(followUpDate)}
              </span>
              {followUpCount && followUpFrequency && !followUpDateTouched
                ? ` — ${formatFollowUpInterval(
                    followUpCount,
                    followUpFrequency,
                  )} from today`
                : ""}
            </span>
          </div>
        )}
      </SectionCard>
    ),
    referral:
      canReferFromConsultation && consultation.id ? (
        <SectionCard icon={ArrowRightLeft} title="Referral">
          <ConsultationReferralPanel
            appointmentId={consultation.id}
            currentDoctorId={consultation.doctorId}
            diagnosis={formatReferralDiagnosis(diagnoses)}
          />
        </SectionCard>
      ) : null,
  };

  const visibleConsultationSectionOrder = consultationSectionOrder.filter(
    (id) =>
      Boolean(consultationSectionNodes[id]) &&
      isConsultationSectionEnabled(id),
  );

  const consultationPanel = (
    <div className="flex flex-col gap-3">
      {isPatientSidebarLoading ? (
        <ConsultationPanelSkeleton />
      ) : (
        <Reorder.Group
          as="div"
          axis="y"
          values={visibleConsultationSectionOrder}
          onReorder={handleConsultationSectionReorder}
          className="flex flex-col gap-3"
        >
          {visibleConsultationSectionOrder.map((sectionId) => {
            const sectionNode = consultationSectionNodes[sectionId];
            const sectionDefaultOpen =
              isConsultationSectionDefaultOpen(sectionId);
            const sectionWithDefaultOpen = isValidElement(sectionNode)
              ? cloneElement(sectionNode as any, {
                  defaultOpen: sectionDefaultOpen,
                  // Re-mount the card when the admin's default-open value loads
                  // so a "collapsed by default" section reflects the setting.
                  key: `${sectionId}:${sectionDefaultOpen ? "open" : "closed"}`,
                })
              : sectionNode;
            return (
              <DraggableConsultationSection key={sectionId} value={sectionId}>
                {sectionWithDefaultOpen}
              </DraggableConsultationSection>
            );
          })}
        </Reorder.Group>
      )}

      <div className="flex items-center justify-between gap-3 pt-2 pb-4 lg:hidden">
        <Button
          variant="outline"
          className="flex-1 text-xs h-9"
          onClick={handleCancelConsultation}
        >
          <XCircle className="w-3.5 h-3.5 mr-1.5" />
          Cancel
        </Button>
        <Button
          variant="outline"
          className="flex-1 text-xs h-9"
          onClick={handleSaveDraft}
          disabled={isPersistingConsultation}
        >
          <Save className="w-3.5 h-3.5 mr-1.5" />
          Save Draft
        </Button>
        <Button
          className="flex-1 text-xs h-9 text-white"
          style={{ backgroundColor: "var(--brand-primary)" }}
          onClick={handleCompleteConsultation}
          disabled={isPersistingConsultation}
        >
          <CheckCircle className="w-3.5 h-3.5 mr-1.5" />
          Complete
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-full flex-col lg:h-full lg:min-h-0">
      <PageHeader
        title={`Consultation - ${consultation.patientName}`}
        breadcrumbs={[
          {
            label: "Consultations",
            onClick: () => navigateTo("/opd/consultations"),
          },
          {
            label: "All Consultations",
            onClick: () => navigateTo("/opd/consultations"),
          },
          { label: `${consultation.id} - Active` },
        ]}
        actions={[
          {
            label: "Educate",
            icon: PenLine,
            onClick: () => setShowEducationCanvas(true),
            variant: "outline",
          },
          {
            label: "Preview",
            icon: Eye,
            onClick: () => void handlePreview(),
            variant: "outline",
          },
          {
            label: "Save Draft",
            icon: Save,
            onClick: handleSaveDraft,
            variant: "outline",
            disabled: isPersistingConsultation,
          },
          {
            label: "Print",
            icon: Printer,
            onClick: () => void handlePrint(),
            variant: "outline",
          },
          {
            label: "Complete",
            icon: CheckCircle,
            onClick: handleCompleteConsultation,
            variant: "primary",
            disabled: isPersistingConsultation,
          },
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="flex flex-col gap-4 px-4 py-4 lg:min-h-0 lg:flex-1 lg:overflow-hidden">
        {/* Top Bar — Patient Summary + Timer */}
        <div className="shrink-0 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 p-3 md:p-4 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50/50 dark:bg-zinc-900/30">
          <div className="flex items-center gap-3">
            <Avatar className="h-10 w-10 shrink-0">
              {patientSidebarSummary?.avatarUrl ? (
                <AvatarImage
                  src={normalizeAssetUrl(patientSidebarSummary.avatarUrl)}
                  alt={consultation.patientName}
                  className="object-cover"
                />
              ) : null}
              <AvatarFallback
                className="text-white text-sm"
                style={{
                  backgroundColor: "var(--brand-primary)",
                  fontWeight: 600,
                }}
              >
                {patientInitials}
              </AvatarFallback>
            </Avatar>
            <div>
              <div className="flex items-center gap-2">
                <span
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  {consultation.patientName}
                </span>
                <Badge
                  variant="outline"
                  className="text-[0.625rem] px-1.5 py-0 border-gray-300 dark:border-zinc-700"
                >
                  {displayRef(consultation.patientCode, consultation.patientId) ?? "—"}
                </Badge>
              </div>
              <div className="flex items-center gap-3 mt-0.5">
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  {consultation.patientAge}y / {consultation.patientGender}
                </span>
                <span className="text-xs text-gray-400 dark:text-zinc-600">
                  |
                </span>
                <span className="text-xs text-gray-500 dark:text-zinc-400 flex items-center gap-1">
                  <Stethoscope className="w-3 h-3" />
                  {consultation.doctorName}
                </span>
                <span className="text-xs text-gray-400 dark:text-zinc-600">
                  |
                </span>
                <span className="text-xs text-gray-500 dark:text-zinc-400">
                  {consultation.department}
                </span>
                {procedurePackageChipLabel ? (
                  <>
                    <span className="text-xs text-gray-400 dark:text-zinc-600">
                      |
                    </span>
                    <Badge
                      variant="outline"
                      className="max-w-[260px] truncate border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/10 px-2 py-0.5 text-[0.625rem] text-[var(--brand-primary-hover)] dark:border-[var(--brand-primary)]/40 dark:text-[#4fb3d3]"
                    >
                      {procedurePackageChipLabel}
                    </Badge>
                  </>
                ) : null}
                {isVideoMode && (
                  <>
                    <span className="text-xs text-gray-400 dark:text-zinc-600">
                      |
                    </span>
                    <Badge
                      variant="outline"
                      className="text-[0.625rem] px-1.5 py-0 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 bg-blue-500/10"
                    >
                      <Video className="w-2.5 h-2.5 mr-0.5" />
                      Video
                    </Badge>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="text-xs px-2 py-0.5 border-gray-300 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
            >
              <Hash className="w-3 h-3 mr-1" />
              {consultation.tokenNo}
            </Badge>
            <AutosaveIndicator
              status={consultationAutosave.status}
              error={consultationAutosave.error}
            />
            <ConsultationTimer startedAt={startedAt} />
          </div>
        </div>

        {/* Main Layout: Consultation Workspace + Patient Panel */}
        <div className="flex flex-col lg:min-h-0 lg:flex-1 lg:overflow-hidden">
          <div className="space-y-4 lg:hidden">
            {consultationPanel}
            {patientPanel}
          </div>
          <div
            ref={desktopSplitRef}
            className="hidden min-h-0 flex-1 overflow-hidden lg:flex"
          >
            <div className="min-w-0 flex-1 overflow-y-auto overscroll-contain pr-2 pb-2">
              {consultationPanel}
            </div>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize the patient panel"
              aria-valuenow={sidePanelWidth}
              tabIndex={0}
              title="Drag to resize · double-click to reset"
              onPointerDown={handleResizeStart}
              onKeyDown={handleResizeKey}
              onDoubleClick={() =>
                setAndRememberSidePanelWidth(SIDE_PANEL_DEFAULT_WIDTH)
              }
              className="group relative mx-1 flex w-3 shrink-0 cursor-col-resize touch-none items-center justify-center rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/40"
            >
              <div className="h-full w-px bg-gray-200 dark:bg-zinc-800" />
              <div className="absolute left-1/2 top-1/2 flex h-10 w-3 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-sm border border-gray-200 bg-white text-gray-400 shadow-sm transition-colors group-hover:border-gray-300 group-hover:text-gray-500 dark:border-zinc-800 dark:bg-black dark:text-zinc-500 dark:group-hover:border-zinc-700 dark:group-hover:text-zinc-300">
                <GripVertical className="h-4 w-4" />
              </div>
            </div>
            <div
              className="h-full shrink-0 overflow-y-auto overscroll-contain pl-2 pb-2"
              style={{ width: `${sidePanelWidth}px` }}
            >
              {patientPanel}
            </div>
          </div>
        </div>
      </div>

      <PatientEducationCanvas
        open={showEducationCanvas}
        onClose={() => setShowEducationCanvas(false)}
        patientName={consultation.patientName}
        patientId={consultation.patientId}
        appointmentId={consultation.id}
      />

      {showPreview ? (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-start justify-center overflow-y-auto cursor-pointer"
          onClick={() => setShowPreview(false)}
        >
          <div
            className="w-full max-w-[794px] my-6 mx-4 cursor-default"
            onClick={(event) => event.stopPropagation()}
          >
            <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 ${MODAL_HEADER_BAND_CLASS}`}>
              <div className="flex items-center gap-3">
                <h2 className="text-lg leading-tight font-semibold tracking-tight">
                  Consultation Preview
                </h2>
                {/* The clinic's default design is preselected; another can be
                    chosen for this print. Print and Download follow it. */}
                <label className="flex items-center gap-1.5 text-xs text-white/70">
                  Design
                  <select
                    aria-label="Print design"
                    value={previewView?.template ?? ""}
                    disabled={!previewView || isSwitchingTemplate}
                    onChange={(event) => {
                      const next = event.target.value;
                      if (isConsultationPrintTemplate(next)) {
                        void handlePreviewTemplateChange(next);
                      }
                    }}
                    className="h-7 rounded border border-white/20 bg-white/10 px-2 text-xs text-white disabled:opacity-60 [&>option]:text-gray-900"
                  >
                    {CONSULTATION_PRINT_TEMPLATE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  {isSwitchingTemplate ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : null}
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs h-7 gap-1.5 bg-white/10 border-white/20 text-white hover:bg-white/20"
                  disabled={!previewView}
                  onClick={() =>
                    openInlinePdf(
                      buildPdfUrlWithDisposition(
                        printableSummaryUrl(previewView?.template),
                        "inline",
                      ),
                    )
                  }
                >
                  <Printer className="w-3 h-3" /> Print
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs h-7 gap-1.5 bg-white/10 border-white/20 text-white hover:bg-white/20"
                  disabled={!previewView}
                  onClick={() =>
                    downloadPdf(printableSummaryUrl(previewView?.template))
                  }
                >
                  <Download className="w-3 h-3" /> Download PDF
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs h-7 gap-1.5 bg-white/10 border-white/20 text-white hover:bg-white/20"
                  onClick={() => {
                    void handleSaveDraft();
                    setShowPreview(false);
                  }}
                  disabled={isPersistingConsultation}
                >
                  <Save className="w-3 h-3" /> Save Draft
                </Button>
                <button
                  type="button"
                  onClick={() => setShowPreview(false)}
                  aria-label="Close preview"
                  className={MODAL_HEADER_CLOSE_CLASS}
                >
                  <X />
                </button>
              </div>
            </div>

            {/* The sheet as a page on the dimmed screen, nothing around it:
                a grey padded frame between the two read as a box inside a
                box. Print and Download give the PDF of it. */}
            <div className="overflow-hidden rounded-lg shadow-2xl">
              {previewError ? (
                <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 bg-white p-6 text-center">
                  <p className="text-sm text-red-600" style={{ fontWeight: 500 }}>
                    {previewError}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handlePreview()}
                  >
                    Try again
                  </Button>
                </div>
              ) : previewView ? (
                <ConsultationSummaryPreview view={previewView} />
              ) : (

                <div className="flex min-h-[60vh] items-center justify-center gap-2 bg-white text-sm text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving and preparing the preview…
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <Dialog
        open={isAiRequestPayloadOpen}
        onOpenChange={setIsAiRequestPayloadOpen}
      >
        <DialogContent className="sm:max-w-4xl max-h-[88vh] bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 overflow-hidden">
          <DialogHeader>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-white" />
                  AI Payload
                </DialogTitle>
                <DialogDescription>
                  User prompt, transcript, and clinical context used for this AI
                  prescription request.
                </DialogDescription>
              </div>
              {aiRequestPayload ? (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void copyAiDebugJson()}
                    className="h-8 text-xs gap-1.5 rounded-full border border-white/40 bg-white/15 text-white hover:bg-white/25 hover:text-white dark:hover:bg-white/25"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy JSON
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={exportAiDebugJson}
                    className="h-8 text-xs gap-1.5 rounded-full border border-white/40 bg-white/15 text-white hover:bg-white/25 hover:text-white dark:hover:bg-white/25"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export JSON
                  </Button>
                </div>
              ) : null}
            </div>
          </DialogHeader>

          <div className="max-h-[68vh] overflow-y-auto pr-1 space-y-4">
            {!aiRequestPayload ? (
              <div className="rounded-md border border-gray-200 dark:border-zinc-800 p-4 text-sm text-gray-500 dark:text-zinc-400">
                No AI payload is available for this consultation.
              </div>
            ) : (
              <>
                {aiRequestPayload.generatedAt ? (
                  <div className="rounded-md border border-gray-200 dark:border-zinc-800 p-3">
                    <p
                      className="text-xs text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 600 }}
                    >
                      Generated At
                    </p>
                    <p className="mt-1 text-sm text-gray-900 dark:text-white">
                      {new Date(aiRequestPayload.generatedAt).toLocaleString(
                        "en-IN",
                      )}
                    </p>
                  </div>
                ) : null}

                <div className="space-y-3">
                  <p
                    className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                    style={{ fontWeight: 600 }}
                  >
                    User Prompts
                  </p>
                  {aiRequestPayload.prompts.length > 0 ? (
                    aiRequestPayload.prompts.map((prompt, index) => (
                      <div
                        key={`${prompt.provider}-${prompt.label}-${index}`}
                        className="rounded-md border border-gray-200 dark:border-zinc-800 overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-gray-50 dark:bg-zinc-900/60 flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="text-[0.6875rem]">
                            {prompt.provider}
                          </Badge>
                          <span className="text-xs text-gray-500 dark:text-zinc-400">
                            {prompt.model}
                          </span>
                          <span className="text-xs text-gray-400 dark:text-zinc-500">
                            {prompt.label}
                          </span>
                        </div>
                        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words bg-white dark:bg-zinc-950 p-3 text-xs leading-5 text-gray-700 dark:text-zinc-300">
                          {prompt.userPrompt}
                        </pre>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-md border border-gray-200 dark:border-zinc-800 p-3 text-sm text-gray-500 dark:text-zinc-400">
                      Prompt metadata is not available for this saved AI state.
                    </div>
                  )}
                </div>

                <div className="rounded-md border border-gray-200 dark:border-zinc-800 overflow-hidden">
                  <div className="px-3 py-2 bg-gray-50 dark:bg-zinc-900/60">
                    <p
                      className="text-xs text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 600 }}
                    >
                      Transcript
                    </p>
                  </div>
                  <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words bg-white dark:bg-zinc-950 p-3 text-xs leading-5 text-gray-700 dark:text-zinc-300">
                    {aiRequestPayload.transcript || "No transcript captured."}
                  </pre>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-md border border-gray-200 dark:border-zinc-800 overflow-hidden">
                    <div className="px-3 py-2 bg-gray-50 dark:bg-zinc-900/60">
                      <p
                        className="text-xs text-gray-500 dark:text-zinc-400"
                        style={{ fontWeight: 600 }}
                      >
                        RAG Context
                      </p>
                    </div>
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words bg-white dark:bg-zinc-950 p-3 text-xs leading-5 text-gray-700 dark:text-zinc-300">
                      {formatAiPayloadJson(aiRequestPayload.ragContext)}
                    </pre>
                  </div>

                  <div className="rounded-md border border-gray-200 dark:border-zinc-800 overflow-hidden">
                    <div className="px-3 py-2 bg-gray-50 dark:bg-zinc-900/60">
                      <p
                        className="text-xs text-gray-500 dark:text-zinc-400"
                        style={{ fontWeight: 600 }}
                      >
                        Patient Context
                      </p>
                    </div>
                    <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words bg-white dark:bg-zinc-950 p-3 text-xs leading-5 text-gray-700 dark:text-zinc-300">
                      {formatAiPayloadJson(
                        aiRequestPayload.patientClinicalContext,
                      )}
                    </pre>
                  </div>
                </div>

                <div className="rounded-md border border-gray-200 dark:border-zinc-800 overflow-hidden">
                  <div className="px-3 py-2 bg-gray-50 dark:bg-zinc-900/60">
                    <p
                      className="text-xs text-gray-500 dark:text-zinc-400"
                      style={{ fontWeight: 600 }}
                    >
                      AI Response Data
                    </p>
                  </div>
                  <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words bg-white dark:bg-zinc-950 p-3 text-xs leading-5 text-gray-700 dark:text-zinc-300">
                    {formatAiPayloadJson(aiRequestPayload.aiResponseData)}
                  </pre>
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!unpaidStartDialog}
        onOpenChange={(open) => {
          if (!open && !isSubmittingUnpaidStart) {
            setUnpaidStartDialog(null);
            unpaidStartForm.reset({
              reasonOption: "",
              reasonOther: "",
            });
          }
        }}
      >
        <DialogContent className="sm:max-w-md bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-white" />
              Complete Consultation Without Payment
            </DialogTitle>
            <DialogDescription>
              Invoice is unpaid for{" "}
              <span style={{ fontWeight: 600 }}>
                {unpaidStartDialog?.patientLabel}
              </span>
              . Enter reason to continue and complete this consultation.
            </DialogDescription>
          </DialogHeader>

          <Form {...unpaidStartForm}>
            <form onSubmit={handleConfirmStartUnpaid} className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  Reason <span className="text-red-500">*</span>
                </p>
                <Controller
                  control={unpaidStartForm.control}
                  name="reasonOption"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={field.onChange}
                      disabled={isSubmittingUnpaidStart}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select reason" />
                      </SelectTrigger>
                      <SelectContent>
                        {unpaidStartReasonOptions.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option === "other" ? "Other" : option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                {unpaidStartForm.formState.errors.reasonOption?.message ? (
                  <p className="text-xs text-red-500">
                    {unpaidStartForm.formState.errors.reasonOption.message}
                  </p>
                ) : null}

                {unpaidStartReasonOption === "other" ? (
                  <>
                    <Controller
                      control={unpaidStartForm.control}
                      name="reasonOther"
                      render={({ field }) => (
                        <Textarea
                          {...field}
                          value={field.value ?? ""}
                          placeholder="Enter custom reason"
                          rows={3}
                          disabled={isSubmittingUnpaidStart}
                          className="resize-none"
                        />
                      )}
                    />
                    {unpaidStartForm.formState.errors.reasonOther?.message ? (
                      <p className="text-xs text-red-500">
                        {unpaidStartForm.formState.errors.reasonOther.message}
                      </p>
                    ) : null}
                  </>
                ) : null}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  className="border-gray-200 dark:border-zinc-700"
                  disabled={isSubmittingUnpaidStart}
                  onClick={() => {
                    setUnpaidStartDialog(null);
                    unpaidStartForm.reset({
                      reasonOption: "",
                      reasonOther: "",
                    });
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="bg-amber-600 hover:bg-amber-700 text-white"
                  disabled={isSubmittingUnpaidStart}
                >
                  Complete Consultation
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {canUseLabOrders ? (
        <ConsultationLabOrderPanel
          open={isLabOrderPanelOpen}
          onOpenChange={handleLabOrderPanelOpenChange}
          draft={labOrderDraft}
          patientName={consultation.patientName}
          patientCode={consultation.patientCode}
          testsCatalog={labTestOptions}
          previousTests={previousLabTests}
          reportedOrderIds={reportedLabOrders.map((order) => order.id)}
          onSave={handleSaveLabOrderDraft}
          onTestCreated={(test) =>
            setLabTestOptions((current) =>
              current.some((option) => option.id === test.id)
                ? current
                : [...current, test].sort((a, b) => a.name.localeCompare(b.name)),
            )
          }
        />
      ) : null}
    </div>
  );
}

export function StartConsultationPage() {
  const { id } = useParams();
  const consultationId = Array.isArray(id) ? (id[0] ?? "") : (id ?? "");
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { consultation, isLoading } = useOpdConsultationRecord(consultationId);
  // A completed consultation is final: every way in (calendar EMR, OPD
  // dashboard, patient sidebar…) lands on its read-only record instead of the
  // editor, so it cannot be restarted or changed. The server refuses it too.
  const isCompleted = consultation?.status === "Completed";
  useEffect(() => {
    if (isCompleted && consultationId) {
      navigateTo(`/opd/consultations/${consultationId}/view`, {
        replace: true,
      });
    }
  }, [consultationId, isCompleted, navigateTo]);

  if (isLoading || isCompleted) {
    return null;
  }

  if (!consultation) {
    return (
      <>
        <PageHeader
          title="Consultation Not Found"
          breadcrumbs={[
            {
              label: "Consultations",
              onClick: () => navigateTo("/opd/consultations"),
            },
            { label: "Not Found" },
          ]}
          layout="breadcrumb-left"
          isPinned={isHeaderPinned}
          onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        />
        <div className="px-4 py-16 text-center">
          <p className="text-gray-500 dark:text-zinc-400">
            Consultation not found.
          </p>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => navigateTo("/opd/consultations")}
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Consultations
          </Button>
        </div>
      </>
    );
  }

  return (
    <StartConsultationWorkspace
      key={consultation.id}
      consultation={consultation}
    />
  );
}
