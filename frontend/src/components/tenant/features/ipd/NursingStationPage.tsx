"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/static-components */
// @ts-nocheck
import { useState, useMemo, useCallback, useEffect } from "react";
import {
  Activity,
  Heart,
  Thermometer,
  Wind,
  Droplets,
  Clock,
  Plus,
  Save,
  FileText,
  Pill,
  CheckCircle,
  XCircle,
  AlertTriangle,
  User,
  BedDouble,
  Stethoscope,
  Search,
  Eye,
  X,
  MoreHorizontal,
  ShieldAlert,
  Mic,
  CalendarDays,
  Utensils,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card } from "@/components/ui/card";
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
import { doseTiming, MAR_REASON_LABELS, NOT_GIVEN_STATUSES, timingLabel } from "./ipd-orders.helpers";
import { ipdNursingService, type WorklistRow } from "@/services/ipd-nursing.service";
import { attentionItems, isNewsUrgent, NEWS_STYLE } from "./nursing-care.helpers";
import { useAuth } from "@/contexts/AuthContext";
import { AiScribeDialog } from "./AiScribeDialog";
import { WardRosterPanel } from "./WardRosterPanel";
import { KitchenSlipDialog } from "./DietPanel";
import { InfectionControlDialog, IsolationBadges } from "./InfectionPanel";
import { CONSCIOUSNESS_LEVELS, emptyVitalsForm, isVitalsCritical, systolicOf, vitalsFormPayload, vitalsSummary } from "./nursing-vitals.helpers";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { toast } from "sonner";
import {
  ipdAdmissionsService,
  type AdmissionResponseDto,
} from "@/services/ipd-admissions.service";
import {
  ipdClinicalService,
  type VitalRecordResponseDto,
  type MedicationAdministrationResponseDto,
  type NursingNoteResponseDto,
} from "@/services/ipd-clinical.service";
import { ColumnDef, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { useChartColors } from "@/components/tenant/dashboard/hooks/useChartColors";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";

interface NursingWorklistPatient {
  id: string;
  patientId: string;
  patientName: string;
  uhid: string;
  age: number;
  gender: string;
  allergies: string[];
  ward: string;
  bedNumber: string;
  admittingDoctor: string;
}

function toWorklistPatient(a: AdmissionResponseDto): NursingWorklistPatient {
  return {
    id: a.id,
    patientId: a.patientId,
    patientName: a.patientName,
    uhid: a.patientUhid ?? "—",
    age: a.patientAge ?? 0,
    gender: a.patientGender ?? "—",
    allergies: a.patientAllergies ?? [],
    ward: a.ward,
    bedNumber: a.bedNumber,
    admittingDoctor: a.doctorName,
  };
}

const tabClass =
  "flex-1 rounded-none border-0 bg-gray-100 dark:bg-zinc-900 data-[state=active]:bg-white data-[state=active]:dark:bg-black data-[state=active]:border-l data-[state=active]:border-r data-[state=active]:border-t data-[state=active]:border-gray-200 data-[state=active]:dark:border-zinc-800 px-4 py-2.5 shadow-none -ml-[1px] data-[state=active]:mb-[-1px] data-[state=active]:pb-[calc(0.625rem+1px)]";

export function NursingStationPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } = useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();

  // What this user may do on the ward. The page opens for anyone with a
  // nursing permission; each action needs its own.
  const { permissionSlugs, permissionsLoading } = useAuth();
  const can = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  const canVitals = can("tenant:ipd.nursing:vitals");
  const canNotes = can("tenant:ipd.nursing:notes");
  const canSecondCheck = !permissionsLoading && hasPermissionSlug(permissionSlugs, "tenant:ipd.nursing:second-check");
  const canAdminister = can("tenant:ipd.nursing:administer");

  const [activeTab, setActiveTab] = useState("worklist");
  const [isKitchenOpen, setIsKitchenOpen] = useState(false);
  const [isInfectionOpen, setIsInfectionOpen] = useState(false);
  const [holdTarget, setHoldTarget] = useState<{ id: string; medicationName: string; patientName: string } | null>(null);
  const [holdReason, setHoldReason] = useState("");
  const [notGivenStatus, setNotGivenStatus] = useState<"Held" | "Refused" | "Omitted" | "Missed">("Held");
  const [notGivenCode, setNotGivenCode] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [isHolding, setIsHolding] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const [searchQuery, setSearchQuery] = useState("");
  const [wardFilter, setWardFilter] = useState("all");
  const [vitalsTable, setVitalsTable] = useState<Table<VitalRecordResponseDto> | null>(null);
  const [marTable, setMARTable] = useState<Table<MedicationAdministrationResponseDto> | null>(null);
  const [vitalsChartAdmission, setVitalsChartAdmission] = useState("");
  const cc = useChartColors();

  // Add note/vitals/medication sidebars
  const [showAddVitals, setShowAddVitals] = useState(false);
  const [showAddNote, setShowAddNote] = useState(false);
  const [vitalsForm, setVitalsForm] = useState(emptyVitalsForm);
  const [worklistRows, setWorklistRows] = useState<Map<string, WorklistRow>>(new Map());
  const canCare = can("tenant:ipd.nursing:care");
  const loadWardPriorities = useCallback(async () => {
    try {
      const rows = await ipdNursingService.worklist();
      setWorklistRows(new Map(rows.map((r) => [r.admissionId, r])));
    } catch (error) {
      console.error("Failed to load the worklist", error);
    }
  }, [activeBranch?.id]);
  useEffect(() => {
    void loadWardPriorities();
    const timer = window.setInterval(() => void loadWardPriorities(), 60_000);
    return () => window.clearInterval(timer);
  }, [loadWardPriorities]);
  const [noteForm, setNoteForm] = useState({ admissionId: "", category: "", priority: "Normal", note: "" });
  // Set when the note text came from a dictation, so the saved note points back at the draft.
  const [noteAiDraftId, setNoteAiDraftId] = useState<string | null>(null);
  const [dictatingNote, setDictatingNote] = useState(false);

  const [rawActiveAdmissions, setRawActiveAdmissions] = useState<AdmissionResponseDto[]>([]);
  const [isLoadingWorklist, setIsLoadingWorklist] = useState(true);

  const [vitalRecords, setVitalRecords] = useState<VitalRecordResponseDto[]>([]);
  const [isLoadingVitals, setIsLoadingVitals] = useState(true);
  const [medications, setMedications] = useState<MedicationAdministrationResponseDto[]>([]);
  // Doses still to give come first, soonest first; what has been charted follows, newest first.
  const marRows = useMemo(
    () =>
      [...medications].sort((x, y) => {
        const xp = x.status === "Pending";
        const yp = y.status === "Pending";
        if (xp !== yp) return xp ? -1 : 1;
        const diff = Date.parse(x.scheduledAt) - Date.parse(y.scheduledAt);
        return xp ? diff : -diff;
      }),
    [medications],
  );
  const [isLoadingMar, setIsLoadingMar] = useState(true);
  const [nursingNotes, setNursingNotes] = useState<NursingNoteResponseDto[]>([]);
  const [isLoadingNotes, setIsLoadingNotes] = useState(true);

  const loadWorklist = useCallback(async () => {
    try {
      setIsLoadingWorklist(true);
      const data = await ipdAdmissionsService.listAdmissions({
        status: "Active",
        ...(activeBranch?.id ? { branchId: activeBranch.id } : {}),
      });
      setRawActiveAdmissions(data);
    } catch (error) {
      console.error("Failed to load active admissions", error);
      setRawActiveAdmissions([]);
    } finally {
      setIsLoadingWorklist(false);
    }
  }, [activeBranch?.id]);

  const loadVitals = useCallback(async () => {
    try {
      setIsLoadingVitals(true);
      const data = await ipdClinicalService.listVitals();
      setVitalRecords(data);
    } catch (error) {
      console.error("Failed to load vitals", error);
      setVitalRecords([]);
    } finally {
      setIsLoadingVitals(false);
    }
  }, [activeBranch?.id]);

  const loadMedications = useCallback(async () => {
    try {
      setIsLoadingMar(true);
      const data = await ipdClinicalService.listMedications();
      setMedications(data);
    } catch (error) {
      console.error("Failed to load medications", error);
      setMedications([]);
    } finally {
      setIsLoadingMar(false);
    }
  }, [activeBranch?.id]);

  const loadNursingNotes = useCallback(async () => {
    try {
      setIsLoadingNotes(true);
      const data = await ipdClinicalService.listNursingNotes();
      setNursingNotes(data);
    } catch (error) {
      console.error("Failed to load nursing notes", error);
      setNursingNotes([]);
    } finally {
      setIsLoadingNotes(false);
    }
  }, [activeBranch?.id]);

  useEffect(() => {
    loadWorklist();
    loadVitals();
    loadMedications();
    loadNursingNotes();
  }, [loadWorklist, loadVitals, loadMedications, loadNursingNotes]);

  const activeAdmissions = useMemo(
    () => rawActiveAdmissions.map(toWorklistPatient),
    [rawActiveAdmissions],
  );

  useEffect(() => {
    if (!vitalsChartAdmission && activeAdmissions.length > 0) {
      setVitalsChartAdmission(activeAdmissions[0].id);
    }
  }, [activeAdmissions, vitalsChartAdmission]);

  // Stats
  const pendingMeds = medications.filter((m) => m.status === "Pending").length;
  const highPriorityNotes = nursingNotes.filter((n) => n.priority === "High").length;

  // The wards that actually have patients, not a fixed list of names.
  const wardOptions = useMemo(
    () => [...new Set(rawActiveAdmissions.map((a) => a.ward).filter(Boolean))].sort(),
    [rawActiveAdmissions],
  );
  useEffect(() => {
    setWardFilter("all");
  }, [activeBranch?.id]);

  // Filtered patients
  const filteredPatients = useMemo(() => {
    return activeAdmissions.filter((a) => {
      const matchesSearch = !searchQuery ||
        a.patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.bedNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.uhid.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesWard = wardFilter === "all" || a.ward === wardFilter;
      return matchesSearch && matchesWard;
    });
  }, [activeAdmissions, searchQuery, wardFilter]);

  // Vitals DataTable columns
  const vitalsColumns: ColumnDef<VitalRecordResponseDto, any>[] = useMemo(() => [
    {
      accessorKey: "patientName",
      header: "Patient",
      cell: ({ row }) => {
        const v = row.original;
        const initials = v.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
        const isCritical = isVitalsCritical(v);
        return (
          <div className="flex items-center gap-2.5">
            <Avatar className="h-8 w-8 shrink-0">
              <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="text-sm text-gray-900 dark:text-white whitespace-nowrap" style={{ fontWeight: 500 }}>{v.patientName}</span>
                {isCritical && <AlertTriangle className="w-3 h-3 text-red-500 shrink-0" />}
              </div>
              <span className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">{v.ward} / {v.bedNumber}</span>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "recordedAt",
      header: "Recorded At",
      cell: ({ row }) => (
        <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
          {new Date(row.original.recordedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
        </span>
      ),
    },
    {
      id: "news",
      header: "Warning score",
      cell: ({ row }) => {
        const v = row.original;
        if (!v.newsBand) return <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>;
        return (
          <span title={v.newsAdvice ?? undefined} className={`inline-block rounded-full border px-1.5 py-px text-[0.625rem] whitespace-nowrap ${NEWS_STYLE[v.newsBand] ?? ""}`}>
            {v.newsScore} · {v.newsBand}
          </span>
        );
      },
    },
    {
      accessorKey: "bp",
      header: "BP",
      cell: ({ row }) => {
        if (!row.original.bp) return <span className="text-sm text-gray-400 dark:text-zinc-500">—</span>;
        const isHigh = (systolicOf(row.original.bp) ?? 0) > 140;
        return <span className={`text-sm whitespace-nowrap ${isHigh ? "text-red-600 dark:text-red-400" : "text-gray-900 dark:text-white"}`} style={{ fontWeight: 600 }}>{row.original.bp}</span>;
      },
    },
    {
      accessorKey: "pulse",
      header: "Pulse",
      cell: ({ row }) => {
        if (row.original.pulse == null) return <span className="text-sm text-gray-400 dark:text-zinc-500">—</span>;
        const isHigh = row.original.pulse > 100;
        return <span className={`text-sm ${isHigh ? "text-red-600 dark:text-red-400" : "text-gray-700 dark:text-zinc-300"}`} style={isHigh ? { fontWeight: 600 } : undefined}>{row.original.pulse}</span>;
      },
    },
    {
      accessorKey: "temperature",
      header: "Temp (°F)",
      cell: ({ row }) => {
        const temp = row.original.temperature;
        if (temp === null) return <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>;
        const isHigh = temp > 99.5;
        return <span className={`text-sm ${isHigh ? "text-amber-600 dark:text-amber-400" : "text-gray-700 dark:text-zinc-300"}`} style={isHigh ? { fontWeight: 600 } : undefined}>{temp}</span>;
      },
    },
    {
      accessorKey: "spo2",
      header: "SpO2",
      cell: ({ row }) => {
        const spo2 = row.original.spo2;
        if (spo2 === null) return <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>;
        const isLow = spo2 < 94;
        return <span className={`text-sm ${isLow ? "text-red-600 dark:text-red-400" : "text-gray-700 dark:text-zinc-300"}`} style={isLow ? { fontWeight: 700 } : undefined}>{spo2}%</span>;
      },
    },
    {
      accessorKey: "painScore",
      header: "Pain",
      cell: ({ row }) => {
        const ps = row.original.painScore;
        if (ps === null) return <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>;
        return <span className={`text-sm ${ps >= 7 ? "text-red-600 dark:text-red-400" : ps >= 4 ? "text-amber-600 dark:text-amber-400" : "text-gray-700 dark:text-zinc-300"}`}>{ps}/10</span>;
      },
    },
    {
      accessorKey: "recordedByName",
      header: "Recorded By",
      cell: ({ row }) => (
        <span className="text-sm text-gray-500 dark:text-zinc-400 whitespace-nowrap">{row.original.recordedByName}</span>
      ),
    },
  ], []);

  const handleAdministerMedication = useCallback(
    async (id: string, medicationName: string, patientName: string) => {
      try {
        await ipdClinicalService.administerMedication(id, { status: "Administered" });
        toast.success(`${medicationName} given to ${patientName}.`);
        loadMedications();
      } catch (error) {
        console.error("Failed to administer medication", error);
        toast.error(error instanceof Error ? error.message : "Failed to update medication.");
      }
    },
    [loadMedications],
  );

  const confirmHold = async () => {
    if (!holdTarget) return;
    if (!notGivenCode) {
      toast.error("Choose a reason.");
      return;
    }
    if (notGivenCode === "OTHER" && holdReason.trim().length < 3) {
      toast.error("Describe the reason.");
      return;
    }
    setIsHolding(true);
    try {
      await ipdClinicalService.administerMedication(holdTarget.id, {
        status: notGivenStatus,
        reasonCode: notGivenCode,
        notes: holdReason.trim() || undefined,
      });
      toast.success(`${holdTarget.medicationName} recorded as ${notGivenStatus.toLowerCase()} for ${holdTarget.patientName}.`);
      setHoldTarget(null);
      setHoldReason("");
      setNotGivenCode("");
      loadMedications();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to chart the dose.");
    } finally {
      setIsHolding(false);
    }
  };

  const handleSecondCheck = useCallback(
    async (id: string, medicationName: string) => {
      try {
        await ipdClinicalService.secondCheckMedication(id);
        toast.success(`${medicationName} checked. Another nurse can now give it.`);
        loadMedications();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to record the check.");
      }
    },
    [loadMedications],
  );

  // MAR DataTable columns
  const marColumns: ColumnDef<MedicationAdministrationResponseDto, any>[] = useMemo(() => [
    {
      accessorKey: "patientName",
      header: "Patient",
      cell: ({ row }) => {
        const m = row.original;
        const initials = m.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
        return (
          <div className="flex items-center gap-2.5">
            <Avatar className="h-8 w-8 shrink-0">
              <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <span className="text-sm text-gray-900 dark:text-white whitespace-nowrap block" style={{ fontWeight: 500 }}>{m.patientName}</span>
              <span className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">{m.ward} / {m.bedNumber}</span>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "medicationName",
      header: "Medication",
      cell: ({ row }) => (
        <div className="min-w-0">
          <span className="text-sm text-gray-900 dark:text-white block" style={{ fontWeight: 500 }}>
            {row.original.medicationName}
            {row.original.dose ? <span className="text-gray-500 dark:text-zinc-400"> · {row.original.dose}</span> : null}
          </span>
          <span className="text-xs text-gray-500 dark:text-zinc-400">
            {row.original.route}
            {row.original.isPrn ? " · PRN" : ""}
          </span>
          {row.original.isHighAlert && (
            <span className="mt-0.5 flex items-center gap-0.5 text-[0.625rem] text-amber-700 dark:text-amber-400">
              <ShieldAlert className="h-3 w-3" />
              High alert{row.original.secondCheckedByName ? ` · checked by ${row.original.secondCheckedByName}` : " · needs a second check"}
            </span>
          )}
        </div>
      ),
    },
    {
      accessorKey: "scheduledAt",
      header: "Scheduled",
      cell: ({ row }) => (
        <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">
          {new Date(row.original.scheduledAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
          {row.original.status === "Pending" && !row.original.isPrn && (
            <span className={`block text-[0.625rem] ${doseTiming(row.original.scheduledAt, now) === "overdue" ? "text-red-600 dark:text-red-400" : "text-gray-500 dark:text-zinc-400"}`}>
              {timingLabel(row.original.scheduledAt, now)}
            </span>
          )}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const s = row.original.status;
        return (
          <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 whitespace-nowrap ${
            s === "Administered" ? "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800" :
            s === "Held" || s === "Refused" || s === "Omitted" || s === "Missed" ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800" :
            "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800"
          }`}>
            {s === "Administered" ? <CheckCircle className="w-3 h-3 mr-0.5" /> : s === "Pending" ? <Clock className="w-3 h-3 mr-0.5" /> : <XCircle className="w-3 h-3 mr-0.5" />}
            {s === "Administered" ? "Given" : s}
          </Badge>
        );
      },
    },
    {
      id: "administered",
      header: "Administered",
      cell: ({ row }) => {
        const m = row.original;
        if (!m.administeredAt) return <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>;
        return (
          <div className="min-w-0">
            <span className="text-sm text-gray-700 dark:text-zinc-300 block whitespace-nowrap">
              {new Date(m.administeredAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
            </span>
            <span className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">{m.administeredByName}</span>
          </div>
        );
      },
    },
    {
      id: "notes",
      header: "Notes",
      cell: ({ row }) => {
        const { reasonCode, notes } = row.original;
        if (!reasonCode && !notes) return <span className="text-xs text-gray-400 dark:text-zinc-500">—</span>;
        return (
          <span className="text-xs text-gray-500 dark:text-zinc-400 max-w-[200px] block">
            {reasonCode ? <span className="block text-amber-700 dark:text-amber-400">{MAR_REASON_LABELS[reasonCode] ?? reasonCode}</span> : null}
            {notes ? <span className="block truncate">{notes}</span> : null}
          </span>
        );
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const m = row.original;
        if (m.status !== "Pending") return null;
        const timing = m.isPrn ? "due" : doseTiming(m.scheduledAt, now);
        const needsCheck = m.isHighAlert && !m.secondCheckedByName;
        const cannotGive = timing === "upcoming" || needsCheck;
        return (
          <div className="flex items-center gap-1">
            {canSecondCheck && needsCheck && (
              <Button
                variant="outline"
                size="sm"
                className="text-[0.625rem] h-6 px-2 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-400"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleSecondCheck(m.id, m.medicationName);
                }}
              >
                <ShieldAlert className="w-3 h-3 mr-0.5" />Check
              </Button>
            )}
            {canAdminister && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={cannotGive}
                  title={timing === "upcoming" ? "Not due yet" : needsCheck ? "Needs a second nurse's check first" : undefined}
                  className="text-[0.625rem] h-6 px-2 border-green-200 dark:border-green-800 text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleAdministerMedication(m.id, m.medicationName, m.patientName);
                  }}
                >
                  <CheckCircle className="w-3 h-3 mr-0.5" />Give
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-[0.625rem] h-6 px-2 border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHoldReason("");
                    setNotGivenCode("");
                    setNotGivenStatus("Held");
                    setHoldTarget({ id: m.id, medicationName: m.medicationName, patientName: m.patientName });
                  }}
                >
                  <XCircle className="w-3 h-3 mr-0.5" />Not given
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ], [canAdminister, canSecondCheck, handleAdministerMedication, handleSecondCheck, now]);

  const handleSaveVitals = useCallback(async () => {
    // No vital is mandatory: record whatever was measured (at least one).
    const parsed = vitalsFormPayload(vitalsForm);
    if (!parsed.ok) {
      toast.error(parsed.problem);
      return;
    }
    try {
      await ipdClinicalService.recordVitals(vitalsForm.admissionId, parsed.payload);
      const scored = await ipdClinicalService.listVitals({ admissionId: vitalsForm.admissionId, limit: 1 });
      const latest = scored[0];
      if (latest?.newsBand && isNewsUrgent(latest.newsBand)) {
        toast.warning(`Warning score ${latest.newsScore} (${latest.newsBand}). ${latest.newsAdvice ?? ""}`, { duration: 12000 });
      } else if (latest?.newsScore != null) {
        toast.success(`Vitals recorded. Warning score ${latest.newsScore} (${latest.newsBand}).`);
      } else {
        toast.success("Vitals recorded successfully.");
      }
      setVitalsForm(emptyVitalsForm);
      setShowAddVitals(false);
      loadVitals();
      void loadWardPriorities();
    } catch (error) {
      console.error("Failed to record vitals", error);
      toast.error(error instanceof Error ? error.message : "Failed to record vitals.");
    }
  }, [vitalsForm, loadVitals]);

  const handleSaveNote = useCallback(async () => {
    if (!noteForm.admissionId || !noteForm.category || !noteForm.note) {
      toast.error("Please fill all required fields.");
      return;
    }
    try {
      await ipdClinicalService.createNursingNote(noteForm.admissionId, {
        category: noteForm.category as any,
        priority: noteForm.priority as any,
        note: noteForm.note,
        ...(noteAiDraftId ? { aiDraftId: noteAiDraftId } : {}),
      });
      toast.success("Nursing note added.");
      setNoteForm({ admissionId: "", category: "", priority: "Normal", note: "" });
      setNoteAiDraftId(null);
      setShowAddNote(false);
      loadNursingNotes();
    } catch (error) {
      console.error("Failed to add nursing note", error);
      toast.error(error instanceof Error ? error.message : "Failed to add nursing note.");
    }
  }, [noteForm, noteAiDraftId, loadNursingNotes]);

  // Filter panel (consistent Card + flex-col md:flex-row pattern)
  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search patient, bed, UHID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
        <Select value={wardFilter} onValueChange={setWardFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="All Wards" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Wards</SelectItem>
            {wardOptions.map((ward) => (
              <SelectItem key={ward} value={ward}>
                {ward}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Nursing Station"
        breadcrumbs={[
          { label: "IPD", onClick: () => navigateTo("/ipd/dashboard") },
          { label: "Nursing Station" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        description={`${activeAdmissions.length} active patients · ${pendingMeds} meds pending · ${highPriorityNotes} alert${highPriorityNotes !== 1 ? "s" : ""}`}
      />

      <div className={`px-4 pb-6 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* ── Diet & kitchen (BR-07): the ward's kitchen slip ── */}
        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => setIsInfectionOpen(true)}>
            <ShieldAlert className="mr-2 h-4 w-4" /> Infection control
          </Button>
          <Button variant="outline" size="sm" onClick={() => setIsKitchenOpen(true)}>
            <Utensils className="mr-2 h-4 w-4" /> Diet &amp; kitchen
          </Button>
        </div>
        <KitchenSlipDialog open={isKitchenOpen} onOpenChange={setIsKitchenOpen} />
        <InfectionControlDialog open={isInfectionOpen} onOpenChange={setIsInfectionOpen} />

        {/* ── KPI Cards (same pattern as IPDDashboardPage) ── */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Active Patients</span>
              <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
                <BedDouble className="w-4 h-4 text-[var(--brand-primary)]" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{activeAdmissions.length}</div>
            <span className="text-xs text-gray-400 dark:text-zinc-500">across all wards</span>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Pending Meds</span>
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                <Pill className="w-4 h-4 text-amber-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{pendingMeds}</div>
            <span className="text-xs text-amber-600 dark:text-amber-400" style={{ fontWeight: 500 }}>scheduled</span>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>Vitals Recorded</span>
              <div className="w-8 h-8 rounded-lg bg-red-500/10 flex items-center justify-center">
                <Activity className="w-4 h-4 text-red-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{vitalRecords.length}</div>
            <span className="text-xs text-gray-400 dark:text-zinc-500">total entries</span>
          </div>
          <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>High Alerts</span>
              <div className="w-8 h-8 rounded-lg bg-orange-500/10 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4 text-orange-500" />
              </div>
            </div>
            <div className="text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{highPriorityNotes}</div>
            <span className="text-xs text-orange-600 dark:text-orange-400" style={{ fontWeight: 500 }}>needs attention</span>
          </div>
        </div>

        {/* ── Main Content with Tabs ── */}
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <div className="overflow-x-auto">
              <TabsList className="w-full rounded-none bg-transparent p-0 h-auto border-0 min-w-[700px]">
                <TabsTrigger value="worklist" className={tabClass}>
                  <BedDouble className="w-3.5 h-3.5 mr-1.5" />Patient Worklist
                </TabsTrigger>
                <TabsTrigger value="vitals" className={tabClass}>
                  <Activity className="w-3.5 h-3.5 mr-1.5" />Vitals Charting
                </TabsTrigger>
                <TabsTrigger value="mar" className={tabClass}>
                  <Pill className="w-3.5 h-3.5 mr-1.5" />MAR ({pendingMeds} pending)
                </TabsTrigger>
                <TabsTrigger value="notes" className={tabClass}>
                  <FileText className="w-3.5 h-3.5 mr-1.5" />Nursing Notes
                </TabsTrigger>
                <TabsTrigger value="roster" className={tabClass}>
                  <CalendarDays className="w-3.5 h-3.5 mr-1.5" />Roster &amp; Station Stock
                </TabsTrigger>
              </TabsList>
            </div>

            {/* ═══ Patient Worklist ═══ */}
            <TabsContent value="worklist" className="p-0">
              {/* Worklist as a proper table inside DataTable Card */}
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 dark:bg-zinc-900">
                    <tr className="border-b border-gray-200 dark:border-zinc-800">
                      <th className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Patient</th>
                      <th className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Ward / Bed</th>
                      <th className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Doctor</th>
                      <th className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Latest Vitals</th>
                      <th className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Needs attention</th>
                      <th className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Meds Due</th>
                      <th className="text-left py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>Allergies</th>
                      <th className="text-right py-2.5 px-3 text-[0.6875rem] text-gray-600 dark:text-zinc-400 uppercase tracking-wider sticky right-0 bg-gray-50 dark:bg-zinc-900 border-l border-gray-200 dark:border-zinc-800" style={{ fontWeight: 500 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoadingWorklist ? (
                      <tr>
                        <td colSpan={8} className="py-6 px-3 text-center text-sm text-gray-500 dark:text-zinc-400">
                          Loading active patients…
                        </td>
                      </tr>
                    ) : filteredPatients.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-6 px-3 text-center text-sm text-gray-500 dark:text-zinc-400">
                          No active patients
                        </td>
                      </tr>
                    ) : filteredPatients.map((adm) => {
                      const initials = adm.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
                      const latestVitals = vitalRecords.find((v) => v.admissionId === adm.id);
                      const patientPendingMeds = medications.filter((m) => m.admissionId === adm.id && m.status === "Pending").length;
                      const hasAlert = nursingNotes.some((n) => n.admissionId === adm.id && n.priority === "High");
                      const work = worklistRows.get(adm.id);
                      const isCritical = isNewsUrgent(work?.newsBand ?? null);
                      const attention = work ? attentionItems(work, Date.now()) : [];

                      return (
                        <tr
                          key={adm.id}
                          className={`border-b border-gray-200 dark:border-zinc-800 last:border-b-0 cursor-pointer transition-colors ${
                            hasAlert || isCritical ? "bg-red-500/5 hover:bg-red-500/10" : "hover:bg-gray-50 dark:hover:bg-zinc-900/50"
                          }`}
                          onClick={() => navigateTo(`/ipd/admissions/${adm.id}`)}
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              <Avatar className="h-8 w-8 shrink-0">
                                <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>{initials}</AvatarFallback>
                              </Avatar>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1">
                                  <span
                                    className="text-sm text-gray-900 dark:text-white whitespace-nowrap hover:text-[var(--brand-primary)] hover:underline cursor-pointer" style={{ fontWeight: 500 }}
                                    onClick={(e) => { e.stopPropagation(); openPatientDetail(adm.patientId, adm.patientName); }}
                                  >
                                    {adm.patientName}
                                  </span>
                                  {(hasAlert || isCritical) && <AlertTriangle className="w-3 h-3 text-red-500 shrink-0" />}
                                </div>
                                <span className="text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">{adm.uhid} · {adm.age}y / {adm.gender.charAt(0)}</span>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">{adm.ward} / {adm.bedNumber}</span>
                            {work?.isolation?.length ? (
                              <div className="mt-1">
                                <IsolationBadges precautions={work.isolation} />
                              </div>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="text-sm text-gray-700 dark:text-zinc-300 whitespace-nowrap">{adm.admittingDoctor}</span>
                          </td>
                          <td className="py-2.5 px-3">
                            {latestVitals ? (
                              <div className="flex items-center gap-2 whitespace-nowrap">
                                <span className={`text-xs ${isCritical ? "text-red-600 dark:text-red-400" : "text-gray-500 dark:text-zinc-400"}`} style={isCritical ? { fontWeight: 600 } : undefined}>
                                  {vitalsSummary(latestVitals)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-xs text-gray-400 dark:text-zinc-500">No vitals</span>
                            )}
                            {work?.newsBand && (
                              <span title="Early warning score" className={`mt-1 inline-block rounded-full border px-1.5 py-px text-[0.625rem] ${NEWS_STYLE[work.newsBand] ?? ""}`}>
                                Score {work.newsScore} · {work.newsBand}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {attention.length === 0 ? (
                              <span className="text-xs text-gray-400 dark:text-zinc-500">Nothing urgent</span>
                            ) : (
                              <div className="flex max-w-[16rem] flex-col gap-0.5">
                                {attention.slice(0, 3).map((item) => (
                                  <span key={item.label} className={`text-[0.6875rem] ${item.tone === "red" ? "text-red-600 dark:text-red-400" : item.tone === "amber" ? "text-amber-600 dark:text-amber-400" : "text-gray-500 dark:text-zinc-400"}`}>
                                    {item.label}
                                  </span>
                                ))}
                                {attention.length > 3 && <span className="text-[0.625rem] text-gray-400">+{attention.length - 3} more</span>}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {patientPendingMeds > 0 ? (
                              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800">
                                <Pill className="w-3 h-3 mr-0.5" />{patientPendingMeds}
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[0.625rem] px-1.5 py-0 bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800">
                                <CheckCircle className="w-3 h-3 mr-0.5" />Done
                              </Badge>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {adm.allergies.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {adm.allergies.map((a) => (
                                  <Badge key={a} variant="outline" className="text-[0.5625rem] px-1 py-0 bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800">
                                    {a}
                                  </Badge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-gray-400 dark:text-zinc-500">None</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 sticky right-0 bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400 dark:text-zinc-500" onClick={(e) => e.stopPropagation()}>
                                  <MoreHorizontal className="w-4 h-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
                                <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); navigateTo(`/ipd/admissions/${adm.id}`); }}>
                                  <Eye className="w-4 h-4 mr-2" />View Admission
                                </DropdownMenuItem>
                                {canVitals && (
                                <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); setShowAddVitals(true); setVitalsForm((p) => ({ ...p, admissionId: adm.id })); }}>
                                  <Activity className="w-4 h-4 mr-2" />Record Vitals
                                </DropdownMenuItem>
                                )}
                                {canNotes && (
                                <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); setShowAddNote(true); setNoteForm((p) => ({ ...p, admissionId: adm.id })); }}>
                                  <FileText className="w-4 h-4 mr-2" />Add Note
                                </DropdownMenuItem>
                                )}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {/* Mobile Cards */}
              <div className="md:hidden p-3 space-y-2">
                {filteredPatients.map((adm) => {
                  const initials = adm.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
                  const latestVitals = vitalRecords.find((v) => v.admissionId === adm.id);
                  const patientPendingMeds = medications.filter((m) => m.admissionId === adm.id && m.status === "Pending").length;
                  const hasAlert = nursingNotes.some((n) => n.admissionId === adm.id && n.priority === "High");
                  return (
                    <div
                      key={adm.id}
                      className={`p-3 rounded-lg border cursor-pointer ${hasAlert ? "border-red-200 dark:border-red-800 bg-red-500/5" : "border-gray-200 dark:border-zinc-800"}`}
                      onClick={() => navigateTo(`/ipd/admissions/${adm.id}`)}
                    >
                      <div className="flex items-center gap-2.5 mb-2">
                        <Avatar className="h-8 w-8"><AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)" }}>{initials}</AvatarFallback></Avatar>
                        <div>
                          <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{adm.patientName}</div>
                          <div className="text-xs text-gray-500 dark:text-zinc-400">{adm.ward}/{adm.bedNumber} · {adm.admittingDoctor}</div>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {latestVitals && (
                          <Badge variant="outline" className="text-[0.5625rem] px-1 py-0 border-gray-200 dark:border-zinc-700">
                            {vitalsSummary(latestVitals)}
                          </Badge>
                        )}
                        {patientPendingMeds > 0 && (
                          <Badge variant="outline" className="text-[0.5625rem] px-1 py-0 bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800">
                            {patientPendingMeds} meds due
                          </Badge>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </TabsContent>

            {/* ═══ Vitals Charting (DataTable) ═══ */}
            <TabsContent value="vitals" className="p-0">
              <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
                <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Recent Vitals</h4>
                {canVitals && (
                <Button size="sm" className="text-xs h-7 text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => setShowAddVitals(true)}>
                  <Plus className="w-3.5 h-3.5 mr-1" />Record Vitals
                </Button>
                )}
              </div>
              {/* ── Vitals Trend Chart ── */}
              <div className="px-4 py-4 border-b border-gray-200 dark:border-zinc-800">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Vitals Trend</h4>
                  <Select value={vitalsChartAdmission} onValueChange={setVitalsChartAdmission}>
                    <SelectTrigger className="w-[200px] h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {activeAdmissions.map((a) => (
                        <SelectItem key={a.id} value={a.id}>{a.patientName}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {(() => {
                  const chartData = vitalRecords
                    .filter((v) => v.admissionId === vitalsChartAdmission)
                    .slice()
                    .reverse()
                    .map((v) => ({
                      time: new Date(v.recordedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }),
                      pulse: v.pulse,
                      spo2: v.spo2,
                      systolic: systolicOf(v.bp),
                    }));

                  if (chartData.length === 0) {
                    return (
                      <div className="h-[200px] flex items-center justify-center text-sm text-gray-400 dark:text-zinc-500">
                        No vitals recorded yet for this patient.
                      </div>
                    );
                  }

                  const VTip = ({ active, payload, label }: any) => {
                    if (!active || !payload?.length) return null;
                    return (
                      <div className="rounded-lg border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 shadow-lg">
                        <p className="text-xs text-gray-500 dark:text-zinc-400 mb-1" style={{ fontWeight: 500 }}>{label}</p>
                        {payload.map((p: any, i: number) => (
                          <p key={i} className="text-xs" style={{ color: p.color, fontWeight: 600 }}>{p.name}: {p.value}</p>
                        ))}
                      </div>
                    );
                  };
                  return (
                    <div className="h-[200px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData}>
                          <CartesianGrid strokeDasharray="3 3" stroke={cc.grid} />
                          <XAxis dataKey="time" tick={{ fontSize: 9, fill: cc.tickFill }} tickLine={false} axisLine={false} />
                          <YAxis tick={{ fontSize: 10, fill: cc.tickFill }} tickLine={false} axisLine={false} width={30} />
                          <RechartsTooltip content={<VTip />} />
                          <Legend iconSize={8} wrapperStyle={{ fontSize: 10 }} />
                          <Line type="monotone" dataKey="pulse" name="Pulse" stroke="#ef4444" strokeWidth={2} dot={{ r: 3 }} />
                          <Line type="monotone" dataKey="spo2" name="SpO2" stroke="#915287" strokeWidth={2} dot={{ r: 3 }} connectNulls />
                          <Line type="monotone" dataKey="systolic" name="Systolic BP" stroke="#f59e0b" strokeWidth={2} dot={{ r: 3 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  );
                })()}
              </div>
              <DataTable
                columns={vitalsColumns}
                data={vitalRecords}
                loading={isLoadingVitals}
                loadingText="Loading vitals..."
                onTableReady={setVitalsTable}
                getRowId={(row) => row.id}
                noBorder
              />
            </TabsContent>

            {/* ═══ MAR (DataTable) ═══ */}
            <TabsContent value="mar" className="p-0">
              <div className="px-4 py-3 flex items-center justify-between">
                <div>
                  <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Medication Administration Record</h4>
                  <div className="flex items-center gap-3 text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-green-500" /> Administered</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-500" /> Pending</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" /> Held</span>
                  </div>
                </div>
              </div>
              <DataTable
                columns={marColumns}
                data={marRows}
                loading={isLoadingMar}
                loadingText="Loading medications..."
                onTableReady={setMARTable}
                getRowId={(row) => row.id}
                noBorder
              />
            </TabsContent>

            {/* ═══ Nursing Notes ═══ */}
            <TabsContent value="notes" className="p-0">
              <div className="px-4 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
                <h4 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Nursing Notes</h4>
                {canNotes && (
                <Button size="sm" className="text-xs h-7 text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => setShowAddNote(true)}>
                  <Plus className="w-3.5 h-3.5 mr-1" />Add Note
                </Button>
                )}
              </div>
              <div className="divide-y divide-gray-200 dark:divide-zinc-800">
                {isLoadingNotes ? (
                  <div className="px-4 py-6 text-center text-sm text-gray-500 dark:text-zinc-400">Loading nursing notes…</div>
                ) : nursingNotes.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-gray-500 dark:text-zinc-400">No nursing notes yet</div>
                ) : nursingNotes.map((note) => {
                  const initials = note.patientName.split(" ").map((n) => n[0]).join("").slice(0, 2);
                  return (
                    <div key={note.id} className={`px-4 py-3 ${note.priority === "High" ? "bg-red-500/5" : ""}`}>
                      <div className="flex items-start gap-3">
                        <Avatar className="h-8 w-8 shrink-0 mt-0.5">
                          <AvatarFallback className="text-white text-[0.625rem]" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>{initials}</AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{note.patientName}</span>
                            <Badge variant="outline" className={`text-[0.5625rem] px-1.5 py-0 ${
                              note.category === "Alert" ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-800" :
                              note.category === "Medication" ? "bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-800" :
                              note.category === "Post-Op" ? "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-800" :
                              "border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-400"
                            }`}>{note.category}</Badge>
                            <span className="text-xs text-gray-400 dark:text-zinc-500">{note.ward}/{note.bedNumber}</span>
                          </div>
                          <p className="text-sm text-gray-700 dark:text-zinc-300 leading-relaxed">{note.note}</p>
                          {note.priority === "High" && (
                            <div className="mt-1.5">
                              {note.acknowledgedAt ? (
                                <span className="text-xs text-emerald-600 dark:text-emerald-400">
                                  Acknowledged by {note.acknowledgedByName}
                                </span>
                              ) : canCare ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-6 px-2 text-[0.625rem]"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    try {
                                      await ipdNursingService.acknowledgeNote(note.id);
                                      toast.success("Note acknowledged.");
                                      loadNursingNotes();
                                      void loadWardPriorities();
                                    } catch (error) {
                                      toast.error(error instanceof Error ? error.message : "Could not acknowledge the note.");
                                    }
                                  }}
                                >
                                  Acknowledge
                                </Button>
                              ) : (
                                <span className="text-xs text-red-600 dark:text-red-400">Not acknowledged yet</span>
                              )}
                            </div>
                          )}
                          <div className="flex items-center gap-2 mt-1.5 text-xs text-gray-400 dark:text-zinc-500">
                            <span>{note.nurseName}</span>
                            <span>·</span>
                            <span>{new Date(note.recordedAt).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </TabsContent>

            {/* ═══ Duty roster and the ward's own shelf ═══ */}
            <TabsContent value="roster" className="p-0">
              <WardRosterPanel />
            </TabsContent>
          </Tabs>
        </div>
      </div>

      {/* ═══ Add Vitals Sidebar ═══ */}
      {showAddVitals && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/40 cursor-pointer" onClick={() => setShowAddVitals(false)} />
          <div className="relative w-full max-w-md bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 shadow-2xl overflow-y-auto">
            <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                <Activity className="w-4 h-4 inline mr-1.5" style={{ color: "var(--brand-primary)" }} />Record Vitals
              </h3>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setShowAddVitals(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Patient <span className="text-red-500">*</span></Label>
                <Select value={vitalsForm.admissionId} onValueChange={(v) => setVitalsForm((p) => ({ ...p, admissionId: v }))}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Select patient" /></SelectTrigger>
                  <SelectContent>
                    {activeAdmissions.map((a) => (
                      <SelectItem key={a.id} value={a.id}>{a.patientName} — {a.ward}/{a.bedNumber}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Record what was measured. No vital is mandatory, but enter at least one; BP needs both numbers.
              </p>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { key: "bp", label: "BP (mmHg)", placeholder: "120/80", icon: Heart, color: "text-red-500", required: false },
                  { key: "pulse", label: "Pulse (bpm)", placeholder: "72", icon: Activity, color: "text-blue-500", required: false },
                  { key: "temp", label: "Temp (°F)", placeholder: "98.4", icon: Thermometer, color: "text-amber-500", required: false },
                  { key: "spo2", label: "SpO2 (%)", placeholder: "98", icon: Wind, color: "text-emerald-500", required: false },
                  { key: "rr", label: "Resp Rate", placeholder: "16", icon: Activity, color: "text-purple-500", required: false },
                  { key: "painScore", label: "Pain (0-10)", placeholder: "3", icon: AlertTriangle, color: "text-orange-500", required: false },
                  { key: "weight", label: "Weight (kg)", placeholder: "72", icon: User, color: "text-gray-500", required: false },
                  { key: "bloodSugar", label: "Blood Sugar", placeholder: "110", icon: Droplets, color: "text-pink-500", required: false },
                ].map((f) => (
                  <div key={f.key}>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 flex items-center gap-1">
                      <f.icon className={`w-3 h-3 ${f.color}`} />{f.label}{f.required && <span className="text-red-500">*</span>}
                    </Label>
                    <Input
                      value={(vitalsForm as any)[f.key]}
                      onChange={(e) => setVitalsForm((p) => ({ ...p, [f.key]: e.target.value }))}
                      placeholder={f.placeholder}
                      className="h-9 text-sm"
                    />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Consciousness</Label>
                  <Select value={vitalsForm.consciousness || "not-assessed"} onValueChange={(v) => setVitalsForm((p) => ({ ...p, consciousness: v === "not-assessed" ? "" : v }))}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="not-assessed">Not assessed</SelectItem>
                      {CONSCIOUSNESS_LEVELS.map((c) => (
                        <SelectItem key={c} value={c}>{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Sugar taken</Label>
                  <Select value={vitalsForm.glucoseType} onValueChange={(v) => setVitalsForm((p) => ({ ...p, glucoseType: v }))} disabled={!vitalsForm.bloodSugar}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="When" /></SelectTrigger>
                    <SelectContent>
                      {["Fasting", "Random", "After meal"].map((c) => (
                        <SelectItem key={c} value={c}>{c}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <label className="col-span-1 flex items-center gap-2 text-xs text-gray-900 dark:text-white">
                  <input type="checkbox" checked={vitalsForm.onOxygen} onChange={(e) => setVitalsForm((p) => ({ ...p, onOxygen: e.target.checked }))} />
                  On oxygen
                </label>
                {vitalsForm.onOxygen && (
                  <Input value={vitalsForm.oxygenFlow} onChange={(e) => setVitalsForm((p) => ({ ...p, oxygenFlow: e.target.value }))} placeholder="Flow (L/min)" className="h-9 text-sm" />
                )}
              </div>
              <div className="flex gap-2 pt-2">
                <Button className="flex-1 text-xs text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={handleSaveVitals}>
                  <Save className="w-3.5 h-3.5 mr-1" />Save Vitals
                </Button>
                <Button variant="outline" className="text-xs" onClick={() => setShowAddVitals(false)}>Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══ Add Note Sidebar ═══ */}
      {showAddNote && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/40 cursor-pointer" onClick={() => setShowAddNote(false)} />
          <div className="relative w-full max-w-md bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 shadow-2xl overflow-y-auto">
            <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-3 border-b border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
              <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                <FileText className="w-4 h-4 inline mr-1.5" style={{ color: "var(--brand-primary)" }} />Add Nursing Note
              </h3>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setShowAddNote(false)}>
                <X className="w-4 h-4" />
              </Button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Patient <span className="text-red-500">*</span></Label>
                <Select value={noteForm.admissionId} onValueChange={(v) => setNoteForm((p) => ({ ...p, admissionId: v }))}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Select patient" /></SelectTrigger>
                  <SelectContent>
                    {activeAdmissions.map((a) => (
                      <SelectItem key={a.id} value={a.id}>{a.patientName} — {a.ward}/{a.bedNumber}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Category <span className="text-red-500">*</span></Label>
                  <Select value={noteForm.category} onValueChange={(v) => setNoteForm((p) => ({ ...p, category: v }))}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Select" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Assessment">Assessment</SelectItem>
                      <SelectItem value="Medication">Medication</SelectItem>
                      <SelectItem value="Post-Op">Post-Op</SelectItem>
                      <SelectItem value="Alert">Alert / Urgent</SelectItem>
                      <SelectItem value="Handover">Shift Handover</SelectItem>
                      <SelectItem value="Progress">Progress</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">Priority</Label>
                  <Select value={noteForm.priority} onValueChange={(v) => setNoteForm((p) => ({ ...p, priority: v }))}>
                    <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Normal">Normal</SelectItem>
                      <SelectItem value="High">High / Urgent</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <Label className="text-xs font-medium text-gray-900 dark:text-white block">Note <span className="text-red-500">*</span></Label>
                  {noteForm.admissionId && can("tenant:ipd.ai:use") && can("tenant:ipd.nursing:notes") && (
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setDictatingNote(true)}>
                      <Mic className="w-3.5 h-3.5 mr-1" />Dictate
                    </Button>
                  )}
                </div>
                <Textarea
                  rows={5}
                  value={noteForm.note}
                  onChange={(e) => setNoteForm((p) => ({ ...p, note: e.target.value }))}
                  placeholder="Enter nursing observation, assessment, or note..."
                />
              </div>
              <div className="flex gap-2 pt-2">
                <Button className="flex-1 text-xs text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={handleSaveNote}>
                  <Save className="w-3.5 h-3.5 mr-1" />Save Note
                </Button>
                <Button variant="outline" className="text-xs" onClick={() => setShowAddNote(false)}>Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}
      {dictatingNote && noteForm.admissionId && (
        <AiScribeDialog
          admissionId={noteForm.admissionId}
          useCase="ipd_nursing_note"
          open
          onClose={() => setDictatingNote(false)}
          onNursingNote={(values) => {
            setNoteForm((p) => ({ ...p, category: values.category, priority: values.priority, note: values.note }));
            setNoteAiDraftId(values.draftId);
          }}
        />
      )}
      <Dialog open={holdTarget !== null} onOpenChange={(open) => !open && !isHolding && setHoldTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Dose not given</DialogTitle>
            <DialogDescription>
              {holdTarget ? `${holdTarget.medicationName} for ${holdTarget.patientName}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {NOT_GIVEN_STATUSES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setNotGivenStatus(option.value)}
                  className={`rounded-md border px-3 py-2 text-left text-xs ${
                    notGivenStatus === option.value
                      ? "border-[var(--brand-primary)] bg-gray-50 dark:bg-zinc-900"
                      : "border-gray-200 dark:border-zinc-800"
                  }`}
                >
                  <span className="block text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{option.label}</span>
                  <span className="block text-[0.625rem] text-gray-500 dark:text-zinc-400">{option.hint}</span>
                </button>
              ))}
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                Reason <span className="text-red-500">*</span>
              </Label>
              <Select value={notGivenCode} onValueChange={setNotGivenCode}>
                <SelectTrigger>
                  <SelectValue placeholder="Choose a reason" />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(MAR_REASON_LABELS).map(([code, label]) => (
                    <SelectItem key={code} value={code}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                Note {notGivenCode === "OTHER" ? <span className="text-red-500">*</span> : "(optional)"}
              </Label>
              <Textarea
                rows={2}
                maxLength={500}
                value={holdReason}
                onChange={(e) => setHoldReason(e.target.value)}
                placeholder="e.g. Patient nil by mouth, BP 90/60, doctor informed"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setHoldTarget(null)} disabled={isHolding}>
              Cancel
            </Button>
            <Button
              onClick={() => void confirmHold()}
              disabled={isHolding || !notGivenCode}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
            >
              Record
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
