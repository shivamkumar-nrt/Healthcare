
"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { ColumnDef, type SortingState } from "@tanstack/react-table";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Ban,
  Check,
  CheckCircle,
  ChevronsUpDown,
  Clock,
  Eye,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  UserX,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { getTodayIsoDate } from "@/lib/iso-date";
import {
  appointmentsService,
  type AppointmentDoctorMeta,
  type AppointmentPatientMeta,
  type AppointmentReferralItem,
  type AppointmentReferralsResponse,
  type AppointmentReferralStatus,
  type AppointmentReferralType,
  type CreateAppointmentReferralPayload,
} from "@/services/appointments.service";
import {
  formatReferralDate,
  formatReferralPatient,
  getReferralActionVisibility,
  hasPermissionSlug,
  isReferralsColumnServerSortable,
  mapReferralsSortingToApi,
  referralStatusConfirmation,
} from "./referrals.helpers";
import { ReferralDeclineDialog } from "./ReferralDeclineDialog";
import {
  resolveStatusTone,
  statusToneBadge,
  type StatusTone,
} from "@/lib/status-tone";
import { statusToneGround, statusToneText } from "@/lib/status-tone";
import { confirmAction } from "@/components/ui/confirm-dialog";

const statusTones: Record<string, StatusTone> = {
  Pending: "warning",
  Accepted: "info",
  Completed: "success",
  Declined: "danger",
  Cancelled: "neutral",
  "No Show": "warning",
};

const statusIcons: Record<string, LucideIcon> = {
  Pending: Clock,
  Accepted: CheckCircle,
  Completed: CheckCircle,
  Declined: XCircle,
  Cancelled: Ban,
  "No Show": UserX,
};

function referralStatusConfig(status: string) {
  const tone = resolveStatusTone(status, statusTones);
  return {
    bg: statusToneGround(tone),
    text: statusToneText(tone),
    icon: statusIcons[status] ?? Clock,
  };
}

/**
 * Direction, not severity: a referral going out is not worse than one coming
 * in. The tones are borrowed only for their colours here, chosen to keep the
 * three arrows tellable apart at a glance.
 */
const typeConfig: Record<string, { label: string; icon: LucideIcon; color: string }> = {
  Internal: { label: "Internal", icon: ArrowRightLeft, color: statusToneText("info") },
  "External-Out": { label: "External Out", icon: ArrowUpRight, color: statusToneText("warning") },
  "External-In": { label: "External In", icon: ArrowDownLeft, color: statusToneText("success") },
};

/** Urgency is severity, which is exactly what a tone is for. */
const urgencyTones: Record<string, StatusTone> = {
  Routine: "neutral",
  Urgent: "warning",
  Emergency: "danger",
};

/** Digits with spaces, dashes, brackets and a leading +; mirrors the API. */
const REFERRAL_DOCTOR_PHONE_PATTERN = /^[+0-9()\-\s]{6,32}$/;

const newReferralSchema = z
  .object({
    patientId: z.string().min(1, "Patient is required"),
    referralType: z.enum(["Internal", "External-Out", "External-In"]),
    urgency: z.enum(["Routine", "Urgent", "Emergency"]),
    sourceDoctorId: z.string().min(1, "Referring doctor is required"),
    targetDoctorId: z.string().optional(),
    targetDoctorName: z.string().optional(),
    targetDepartmentName: z.string().optional(),
    targetHospitalName: z.string().optional(),
    targetDoctorEmail: z.string().trim().max(320, "Email is too long").optional(),
    targetDoctorPhone: z.string().trim().optional(),
    diagnosis: z.string().optional(),
    reason: z.string().optional(),
    notes: z.string().optional(),
    targetAppointmentDate: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.referralType === "Internal" && !value.targetDoctorId) {
      ctx.addIssue({ code: "custom", path: ["targetDoctorId"], message: "Target doctor is required" });
    }
    // Referring a patient to the doctor who is referring them is no referral.
    // The API refuses it too.
    if (
      value.referralType === "Internal" &&
      value.targetDoctorId &&
      value.targetDoctorId === value.sourceDoctorId
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["targetDoctorId"],
        message: "Target doctor must be different from the referring doctor",
      });
    }
    // When the patient is to be seen cannot already be over. The date input
    // accepted any day, including last month; the API now refuses it too.
    if (
      value.targetAppointmentDate &&
      value.targetAppointmentDate < getTodayIsoDate()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["targetAppointmentDate"],
        message: "Appointment date cannot be in the past",
      });
    }
    if (value.referralType !== "Internal") {
      if (!value.targetDoctorName?.trim()) {
        ctx.addIssue({ code: "custom", path: ["targetDoctorName"], message: "Target doctor is required" });
      }
      if (!value.targetDepartmentName?.trim()) {
        ctx.addIssue({ code: "custom", path: ["targetDepartmentName"], message: "Target department is required" });
      }
      // Optional, but when given it has to be usable: the email is where the
      // outside doctor is told about the referral. Same rules as the API.
      const email = value.targetDoctorEmail?.trim();
      if (email && !z.string().email().safeParse(email).success) {
        ctx.addIssue({ code: "custom", path: ["targetDoctorEmail"], message: "Enter a valid doctor email address" });
      }
      const phone = value.targetDoctorPhone?.trim();
      if (phone && !REFERRAL_DOCTOR_PHONE_PATTERN.test(phone)) {
        ctx.addIssue({ code: "custom", path: ["targetDoctorPhone"], message: "Enter a valid doctor phone number" });
      }
    }
  });

type NewReferralFormValues = z.infer<typeof newReferralSchema>;
type Referral = AppointmentReferralItem;

export function ReferralsPage() {
  const { isHeaderPinned, setIsHeaderPinned, activeBranch } = useTenantDashboardContext();
  // The list follows the header branch picker: the picked branch travels on
  // every request, so a change of branch has to fetch again.
  const activeBranchId = activeBranch?.id ?? null;
  const { permissionSlugs, permissionsLoading, user } = useAuth();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const debouncedSearch = useDebouncedValue(searchQuery, 300);

  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(1);
  const [totalRows, setTotalRows] = useState(0);

  const [isLoading, setIsLoading] = useState(false);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [summary, setSummary] = useState<AppointmentReferralsResponse["summary"]>({ pending: 0, completed: 0, externalOut: 0, externalIn: 0 });

  const [doctorOptions, setDoctorOptions] = useState<AppointmentDoctorMeta[]>([]);
  const [patientOptions, setPatientOptions] = useState<AppointmentPatientMeta[]>([]);
  // The picker searches every patient on the server; only the first 50 were
  // ever offered before, so anyone past them could not be referred.
  const [patientQuery, setPatientQuery] = useState("");
  const [isPatientPickerOpen, setIsPatientPickerOpen] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<AppointmentPatientMeta | null>(null);
  const debouncedPatientQuery = useDebouncedValue(patientQuery, 250);
  const [selectedReferral, setSelectedReferral] = useState<Referral | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isDetailLoading, setIsDetailLoading] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  /** The referral whose decline reason is being asked for. */
  const [decliningReferral, setDecliningReferral] = useState<Referral | null>(null);
  const [isReloading, setIsReloading] = useState(false);
  /*
   * Bumped after anything that changes referrals — a new one, a status change —
   * so the list and the counters above it are fetched again.
   *
   * Creating used to "refresh" by resetting to the first page, which does
   * nothing when the desk is already on it — nearly always — so a referral
   * that had just been saved did not appear until the page was reloaded.
   */
  const [refreshToken, setRefreshToken] = useState(0);
  const requestSeq = useRef(0);

  // New Referral comes with the Referrals tab; Booking still reaches it too.
  const canManageReferrals = useMemo(() => !permissionsLoading && (hasPermissionSlug(permissionSlugs, "tenant:nav.opd.referrals:read") || hasPermissionSlug(permissionSlugs, "tenant:opd.appointment:booking")), [permissionSlugs, permissionsLoading]);
  const canRunWorkflow = canManageReferrals;

  const form = useForm<NewReferralFormValues>({
    resolver: zodResolver(newReferralSchema),
    defaultValues: {
      patientId: "",
      referralType: "Internal",
      urgency: "Routine",
      sourceDoctorId: "",
      targetDoctorId: "",
      targetDoctorName: "",
      targetDepartmentName: "",
      targetHospitalName: "",
      targetDoctorEmail: "",
      targetDoctorPhone: "",
      diagnosis: "",
      reason: "",
      notes: "",
      targetAppointmentDate: "",
    },
  });

  const referralType = form.watch("referralType");
  // Watched at render, not inside the memo: `form` is a stable reference, so a
  // memo keyed on it never recomputes when the picked doctor changes and the
  // selection stayed null for the whole life of the dialog — which failed
  // submission on "referring doctor must have a department" every time.
  const sourceDoctorId = form.watch("sourceDoctorId");
  const targetDoctorId = form.watch("targetDoctorId");
  const selectedSourceDoctor = useMemo(() => doctorOptions.find((d) => d.id === sourceDoctorId) ?? null, [doctorOptions, sourceDoctorId]);
  const selectedTargetDoctor = useMemo(() => doctorOptions.find((d) => d.id === targetDoctorId) ?? null, [doctorOptions, targetDoctorId]);

  useEffect(() => {
    let active = true;
    async function loadMeta() {
      try {
        const [doctors, patients] = await Promise.all([
          appointmentsService.getAppointmentDoctors(),
          appointmentsService.getAppointmentPatients(undefined, 50),
        ]);
        if (!active) return;
        setDoctorOptions(doctors);
        setPatientOptions(patients);
      } catch {
        if (!active) return;
        setDoctorOptions([]);
        setPatientOptions([]);
      }
    }
    void loadMeta();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isPatientPickerOpen) return;
    let active = true;
    appointmentsService
      .getAppointmentPatients(debouncedPatientQuery || undefined, 50)
      .then((patients) => {
        if (active) setPatientOptions(patients);
      })
      .catch(() => {
        if (active) setPatientOptions([]);
      });
    return () => {
      active = false;
    };
  }, [debouncedPatientQuery, isPatientPickerOpen]);

  useEffect(() => {
    setPageIndex(0);
  }, [debouncedSearch, statusFilter, typeFilter, activeBranchId]);

  const loadReferrals = useCallback(
    async (showFailureToast = false) => {
      // Only the newest request may write: a slow earlier one (the old page,
      // the old filter) must not land on top of the fresh result.
      const seq = ++requestSeq.current;
      setIsLoading(true);
      try {
        const sort = mapReferralsSortingToApi(sorting);
        const response = await appointmentsService.getReferrals({
          page: pageIndex + 1,
          pageSize,
          sortBy: sort.sortBy,
          sortOrder: sort.sortOrder,
          search: debouncedSearch.trim() || undefined,
          status:
            statusFilter !== "all"
              ? (statusFilter as AppointmentReferralStatus)
              : undefined,
          referralType:
            typeFilter !== "all"
              ? (typeFilter as AppointmentReferralType)
              : undefined,
        });
        if (seq !== requestSeq.current) return;
        setReferrals(response.items);
        setSummary(response.summary);
        setTotalRows(response.pagination.totalItems ?? 0);
        setPageCount(Math.max(1, response.pagination.totalPages || 1));
      } catch {
        if (seq !== requestSeq.current) return;
        setReferrals([]);
        setSummary({ pending: 0, completed: 0, externalOut: 0, externalIn: 0 });
        setTotalRows(0);
        setPageCount(1);
        if (showFailureToast) {
          toast.error("Failed to load referrals");
        }
      } finally {
        if (seq === requestSeq.current) setIsLoading(false);
      }
    },
    [debouncedSearch, pageIndex, pageSize, sorting, statusFilter, typeFilter],
  );

  useEffect(() => {
    void loadReferrals();
  }, [loadReferrals, refreshToken, activeBranchId]);

  /** Sends a status change; throws so the decline dialog can show the error. */
  const updateStatus = async (
    referral: Referral,
    status: "Accepted" | "Declined" | "Completed" | "Cancelled",
    feedbackNotes?: string,
  ) => {
    try {
      setActionLoadingId(referral.id);
      const updated = await appointmentsService.updateReferralStatus(referral.id, feedbackNotes === undefined ? { status } : { status, feedbackNotes });
      setReferrals((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (selectedReferral?.id === updated.id) setSelectedReferral(updated);
      // The row is already right; the counters, and whether the row still
      // matches a status filter, are not until the list is fetched again.
      setRefreshToken((token) => token + 1);
      toast.success(`Referral marked as ${status}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Every status change asks first (QA A227, A228); a decline asks for its
  // reason in its own dialog (QA A220).
  const handleStatusAction = async (referral: Referral, status: "Accepted" | "Declined" | "Completed" | "Cancelled") => {
    if (status === "Declined") {
      setDecliningReferral(referral);
      return;
    }
    const confirmed = await confirmAction(
      referralStatusConfirmation(status, referral.patientName),
    );
    if (!confirmed) return;
    try {
      await updateStatus(referral, status);
    } catch {
      toast.error("Failed to update referral status");
    }
  };

  const openReferralDetail = async (referral: Referral) => {
    setSelectedReferral(referral);
    setIsDetailOpen(true);
    try {
      setIsDetailLoading(true);
      const detail = await appointmentsService.getReferralById(referral.id);
      setSelectedReferral(detail);
    } catch {
      toast.error("Failed to load referral details");
    } finally {
      setIsDetailLoading(false);
    }
  };

  const onSubmit = form.handleSubmit(async (values) => {
    if (!activeBranch?.id) {
      form.setError("root", { type: "manual", message: "Active branch is required" });
      return;
    }
    if (!selectedSourceDoctor?.departmentId) {
      form.setError("sourceDoctorId", {
        type: "manual",
        message: "Selected referring doctor must have a department",
      });
      return;
    }
    if (
      values.referralType === "Internal" &&
      values.targetDoctorId &&
      !selectedTargetDoctor?.departmentId
    ) {
      form.setError("targetDoctorId", {
        type: "manual",
        message: "Selected target doctor must have a department",
      });
      return;
    }

    const payload: CreateAppointmentReferralPayload = {
      patientId: values.patientId,
      referralType: values.referralType,
      urgency: values.urgency,
      sourceDoctorId: values.sourceDoctorId,
      sourceDepartmentId: selectedSourceDoctor.departmentId,
      sourceBranchId: activeBranch.id,
      diagnosis: values.diagnosis?.trim() || undefined,
      reason: values.reason?.trim() || undefined,
      notes: values.notes?.trim() || undefined,
      targetAppointmentDate: values.targetAppointmentDate || undefined,
      ...(values.referralType === "Internal"
        ? {
            targetDoctorId: values.targetDoctorId,
            targetDepartmentId: selectedTargetDoctor?.departmentId || undefined,
          }
        : {
            targetDoctorName: values.targetDoctorName?.trim() || undefined,
            targetDepartmentName: values.targetDepartmentName?.trim() || undefined,
            targetHospitalName: values.targetHospitalName?.trim() || undefined,
            targetDoctorEmail: values.targetDoctorEmail?.trim() || undefined,
            targetDoctorPhone: values.targetDoctorPhone?.trim() || undefined,
          }),
    };

    try {
      setIsCreating(true);
      await appointmentsService.createReferral(payload);
      toast.success("Referral created successfully");
      form.reset();
      setSelectedPatient(null);
      setPatientQuery("");
      setIsCreateOpen(false);
      // The default order is newest referral date first, so today's referral
      // belongs at the top; the token forces the fetch even when the desk is
      // already on page one.
      setPageIndex(0);
      setRefreshToken((token) => token + 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Something went wrong";
      form.setError("root", { type: "manual", message });
      const lower = message.toLowerCase();
      // The outside doctor's contact, refused by the API.
      if (lower.includes("doctor email") || lower.includes("targetdoctoremail")) {
        form.setError("targetDoctorEmail", { type: "manual", message: "Enter a valid doctor email address" });
        return;
      }
      if (lower.includes("doctor phone") || lower.includes("targetdoctorphone")) {
        form.setError("targetDoctorPhone", { type: "manual", message: "Enter a valid doctor phone number" });
        return;
      }
      // Same doctor on both sides: the fault is the target pick.
      if (lower.includes("must be different")) {
        form.setError("targetDoctorId", { type: "manual", message: "Target doctor must be different from the referring doctor" });
        return;
      }
      // No visit to refer from, or a visit that is not this patient's.
      if (lower.includes("patient")) form.setError("patientId", { type: "manual", message });
      if (lower.includes("sourcedepartmentid") || lower.includes("source department")) form.setError("sourceDoctorId", { type: "manual", message: "Selected referring doctor must have a department" });
      if (lower.includes("targetdepartmentid") || lower.includes("target department")) form.setError("targetDoctorId", { type: "manual", message: "Selected target doctor must have a department" });
      if (lower.includes("doctor")) form.setError("sourceDoctorId", { type: "manual", message });
    } finally {
      setIsCreating(false);
    }
  });

  const columns: ColumnDef<Referral>[] = [
    {
      accessorKey: "referralNumber",
      header: "Ref #",
      enableSorting: false,
      cell: ({ row }) => {
        const tc = typeConfig[row.original.referralType];
        const TIcon = tc.icon;
        return (
          <div>
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{row.original.referralNumber}</span>
            <div className="mt-0.5 flex items-center gap-1">
              <TIcon className={`h-3 w-3 ${tc.color}`} />
              <span className={`text-[0.625rem] ${tc.color}`}>{tc.label}</span>
            </div>
          </div>
        );
      },
    },
    { accessorKey: "patientName", header: "Patient", enableSorting: false },
    { accessorKey: "referredBy", header: "From", enableSorting: false },
    { accessorKey: "referredTo", header: "To", enableSorting: false },
    {
      accessorKey: "urgency",
      header: "Urgency",
      enableSorting: true,
      cell: ({ row }) => <Badge variant="outline" className={`px-1.5 py-0 text-[0.625rem] ${statusToneBadge(resolveStatusTone(row.original.urgency, urgencyTones))}`}>{row.original.urgency}</Badge>,
    },
    {
      accessorKey: "status",
      header: "Status",
      enableSorting: true,
      cell: ({ row }) => {
        const config = referralStatusConfig(row.original.status);
        const Icon = config.icon;
        return (
          <Badge variant="outline" className={`px-1.5 py-0 text-[0.625rem] ${config.bg} ${config.text}`}>
            <Icon className="mr-1 h-3 w-3" />{row.original.status}
          </Badge>
        );
      },
    },
    {
      accessorKey: "referralDate",
      header: "Date",
      enableSorting: true,
      cell: ({ row }) => <span className="text-sm text-gray-600 dark:text-zinc-400">{new Date(row.original.referralDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</span>,
    },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) => {
        const visibility = getReferralActionVisibility({ status: row.original.status, canManageReferrals, canRunWorkflow, viewerUserId: user?.id ?? null, sourceDoctorId: row.original.sourceDoctorId ?? null });
        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400 dark:text-zinc-500" disabled={actionLoadingId === row.original.id}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 border-gray-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
              {visibility.canView ? <DropdownMenuItem className="cursor-pointer" onClick={() => void openReferralDetail(row.original)}><Eye className="mr-2 h-4 w-4" />View Details</DropdownMenuItem> : null}
              {visibility.canAccept ? <DropdownMenuItem className="cursor-pointer" onClick={() => void handleStatusAction(row.original, "Accepted")}><CheckCircle className="mr-2 h-4 w-4" />Accept</DropdownMenuItem> : null}
              {visibility.canDecline ? <DropdownMenuItem className="cursor-pointer" onClick={() => void handleStatusAction(row.original, "Declined")}><XCircle className="mr-2 h-4 w-4" />Decline</DropdownMenuItem> : null}
              {visibility.canComplete ? <DropdownMenuItem className="cursor-pointer" onClick={() => void handleStatusAction(row.original, "Completed")}><CheckCircle className="mr-2 h-4 w-4" />Complete</DropdownMenuItem> : null}
              {visibility.canCancel ? <DropdownMenuItem className="cursor-pointer" onClick={() => void handleStatusAction(row.original, "Cancelled")}><Ban className="mr-2 h-4 w-4" />Cancel</DropdownMenuItem> : null}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input placeholder="Search referrals..." value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="h-9 pl-9 text-sm" />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {Object.keys(statusTones).map((status) => <SelectItem key={status} value={status}>{status}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Type" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="Internal">Internal</SelectItem>
            <SelectItem value="External-Out">External Out</SelectItem>
            <SelectItem value="External-In">External In</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  const shouldShowReferralsShimmer = isLoading && referrals.length === 0;

  return (
    <>
      <PageHeader
        title="Referrals"
        actions={[...(canManageReferrals ? [{ label: "New Referral", icon: Plus, onClick: () => setIsCreateOpen(true), variant: "primary" as const }] : [])]}
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={async () => {
          setIsReloading(true);
          try {
            await loadReferrals(true);
          } finally {
            setIsReloading(false);
          }
        }}
        isReloading={isReloading}
      />

      {shouldShowReferralsShimmer ? (
        <ReferralsPageShimmer isHeaderPinned={isHeaderPinned} />
      ) : (
        <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
          <div className="mb-4 grid grid-cols-2 gap-4 md:grid-cols-4">
            {[
              { label: "Pending", value: summary.pending, icon: Clock, sub: "Awaiting response" },
              { label: "Completed", value: summary.completed, icon: CheckCircle, sub: "Successfully done" },
              { label: "External Out", value: summary.externalOut, icon: ArrowUpRight, sub: "Referred out" },
              { label: "External In", value: summary.externalIn, icon: ArrowDownLeft, sub: "Received" },
            ].map((kpi) => (
              <Card key={kpi.label} className="border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs text-gray-500 dark:text-zinc-400">{kpi.label}</p>
                    <p className="mt-1 text-2xl text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{kpi.value}</p>
                    <p className="mt-0.5 text-[0.6875rem] text-gray-400 dark:text-zinc-500">{kpi.sub}</p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gray-100 dark:bg-zinc-900"><kpi.icon className="h-5 w-5 text-gray-600 dark:text-zinc-400" /></div>
                </div>
              </Card>
            ))}
          </div>

          <DataTable
            columns={columns}
            data={referrals}
            loading={isLoading}
            loadingText="Loading referrals..."
            onRowClick={(row) => void openReferralDetail(row)}
            manualPagination
            pageIndex={pageIndex}
            pageSize={pageSize}
            pageCount={pageCount}
            totalRows={totalRows}
            onPageChange={setPageIndex}
            onPageSizeChange={setPageSize}
            manualSorting
            onSortingChange={(nextSorting) => {
              const filtered = nextSorting.filter((item) => isReferralsColumnServerSortable(String(item.id)));
              setSorting(filtered.slice(0, 1));
            }}
          />
        </div>
      )}

      <Sheet open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        {/* Laid out like the New Referral sheet beside it — a bordered header,
            a padded scrolling body — instead of bare lines pressed against the
            sheet's edge. */}
        <SheetContent className="flex w-full flex-col gap-0 border-l border-gray-200 bg-white p-0 dark:border-zinc-800 dark:bg-black sm:max-w-lg">
          <SheetHeader variant="brand">
            <SheetTitle>{selectedReferral?.referralNumber || "Referral"}</SheetTitle>
            <SheetDescription>
              {selectedReferral ? formatReferralPatient(selectedReferral) : ""}
            </SheetDescription>
          </SheetHeader>
          {selectedReferral ? (
            <ReferralDetailBody referral={selectedReferral} isRefreshing={isDetailLoading} />
          ) : null}
        </SheetContent>
      </Sheet>

      <Sheet open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <SheetContent className="w-full border-l border-gray-200 bg-white p-0 dark:border-zinc-800 dark:bg-black sm:max-w-xl">
          <form onSubmit={onSubmit} noValidate className="flex h-full flex-col">
            <SheetHeader variant="brand">
              <SheetTitle>New Referral</SheetTitle>
              <SheetDescription>
                Refer a patient to another doctor in this clinic, or to or from
                another hospital.
              </SheetDescription>
            </SheetHeader>
            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {/*
                Every field is labelled, and the ones the form will not save
                without carry the mark. They were placeholders before, so
                nothing said what was mandatory until a save failed.
              */}
              <ReferralFormSection title="Patient">
                <ReferralFormField
                  id="referral-patient"
                  label="Patient"
                  required
                  error={form.formState.errors.patientId?.message}
                >
                  <Popover open={isPatientPickerOpen} onOpenChange={setIsPatientPickerOpen}>
                    <PopoverTrigger asChild>
                      <button
                        id="referral-patient"
                        type="button"
                        role="combobox"
                        aria-expanded={isPatientPickerOpen} aria-controls="referral-patient-list"
                        aria-invalid={Boolean(form.formState.errors.patientId)}
                        className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-gray-200 bg-white px-3 text-left text-sm dark:border-zinc-800 dark:bg-zinc-950 aria-[invalid=true]:border-red-400"
                      >
                        {selectedPatient ? (
                          <span className="min-w-0 truncate">
                            <span className="text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                              {selectedPatient.fullName}
                            </span>
                            <span className="ml-1.5 text-xs text-gray-500 dark:text-zinc-400">
                              {[selectedPatient.patientNumber, selectedPatient.phone].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                        ) : (
                          <span className="text-gray-400 dark:text-zinc-500">Search by name, UHID or phone</span>
                        )}
                        <ChevronsUpDown className="h-4 w-4 shrink-0 text-gray-400" />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
                      <Command shouldFilter={false}>
                        <CommandInput
                          value={patientQuery}
                          onValueChange={setPatientQuery}
                          placeholder="Search by name, UHID or phone"
                        />
                        <CommandList id="referral-patient-list">
                          <CommandEmpty>No patient found.</CommandEmpty>
                          <CommandGroup>
                            {patientOptions.map((patient) => (
                              <CommandItem
                                key={patient.id}
                                value={patient.id}
                                onSelect={() => {
                                  setSelectedPatient(patient);
                                  form.setValue("patientId", patient.id, { shouldValidate: true });
                                  setIsPatientPickerOpen(false);
                                }}
                              >
                                <Check
                                  className={`h-4 w-4 ${selectedPatient?.id === patient.id ? "opacity-100" : "opacity-0"}`}
                                />
                                <span className="min-w-0 flex-1 truncate">{patient.fullName}</span>
                                <span className="shrink-0 text-xs text-gray-500 dark:text-zinc-400">
                                  {[patient.patientNumber, patient.phone].filter(Boolean).join(" · ")}
                                </span>
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </ReferralFormField>
              </ReferralFormSection>

              <ReferralFormSection title="Referral">
                <ReferralFormField id="referral-type" label="Type" required>
                  <div id="referral-type" role="radiogroup" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {REFERRAL_TYPE_CHOICES.map((choice) => {
                      const active = referralType === choice.value;
                      const config = typeConfig[choice.value];
                      const Icon = config.icon;
                      return (
                        <button
                          key={choice.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => form.setValue("referralType", choice.value, { shouldValidate: true })}
                          className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                            active
                              ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/5 ring-1 ring-[var(--brand-primary)]"
                              : "border-gray-200 hover:border-gray-300 dark:border-zinc-800 dark:hover:border-zinc-700"
                          }`}
                        >
                          <span className="flex items-center gap-1.5 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                            <Icon className={`h-3.5 w-3.5 ${config.color}`} />
                            {config.label}
                          </span>
                          <span className="mt-0.5 block text-[0.6875rem] leading-snug text-gray-500 dark:text-zinc-400">
                            {choice.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </ReferralFormField>
                <ReferralFormField id="referral-urgency" label="Urgency" required>
                  <div id="referral-urgency" role="radiogroup" className="flex flex-wrap gap-2">
                    {(["Routine", "Urgent", "Emergency"] as const).map((level) => {
                      const active = form.watch("urgency") === level;
                      return (
                        <button
                          key={level}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => form.setValue("urgency", level, { shouldValidate: true })}
                          className={`rounded-full border px-3.5 py-1 text-xs transition-colors ${
                            active
                              ? statusToneBadge(urgencyTones[level] ?? "neutral")
                              : "border-gray-200 text-gray-600 hover:border-gray-300 dark:border-zinc-800 dark:text-zinc-400"
                          }`}
                          style={{ fontWeight: active ? 600 : 500 }}
                        >
                          {level}
                        </button>
                      );
                    })}
                  </div>
                </ReferralFormField>
              </ReferralFormSection>

              <ReferralFormSection title="Doctors">
                <ReferralFormField
                  id="referral-source-doctor"
                  label="Referred by"
                  required
                  error={form.formState.errors.sourceDoctorId?.message}
                >
                  <Select
                    value={form.watch("sourceDoctorId")}
                    onValueChange={(value) => {
                      form.setValue("sourceDoctorId", value, { shouldValidate: true });
                      // The same doctor cannot be on both ends.
                      if (form.getValues("targetDoctorId") === value) {
                        form.setValue("targetDoctorId", "");
                      }
                    }}
                  >
                    <SelectTrigger id="referral-source-doctor" className="h-auto min-h-10" aria-invalid={Boolean(form.formState.errors.sourceDoctorId)}><SelectValue placeholder="Select referring doctor" /></SelectTrigger>
                    <SelectContent>
                      {doctorOptions.map((doctor) => (
                        <SelectItem key={doctor.id} value={doctor.id}>
                          <DoctorOptionLabel doctor={doctor} />
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </ReferralFormField>

                {referralType === "Internal" ? (
                  <ReferralFormField
                    id="referral-target-doctor"
                    label="Referred to"
                    required
                    error={form.formState.errors.targetDoctorId?.message}
                  >
                    <Select value={form.watch("targetDoctorId") || ""} onValueChange={(value) => form.setValue("targetDoctorId", value, { shouldValidate: true })}>
                      <SelectTrigger id="referral-target-doctor" className="h-auto min-h-10" aria-invalid={Boolean(form.formState.errors.targetDoctorId)}><SelectValue placeholder="Select doctor to refer to" /></SelectTrigger>
                      <SelectContent>
                        {/* A doctor does not refer a patient to themselves. */}
                        {doctorOptions
                          .filter((doctor) => doctor.id !== sourceDoctorId)
                          .map((doctor) => (
                            <SelectItem key={doctor.id} value={doctor.id}>
                              <DoctorOptionLabel doctor={doctor} />
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </ReferralFormField>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <ReferralFormField
                      id="referral-target-doctor-name"
                      label="Doctor name"
                      required
                      error={form.formState.errors.targetDoctorName?.message}
                    >
                      <Input id="referral-target-doctor-name" aria-invalid={Boolean(form.formState.errors.targetDoctorName)} {...form.register("targetDoctorName")} placeholder="e.g. Dr. Sneha Nair" />
                    </ReferralFormField>
                    <ReferralFormField
                      id="referral-target-department"
                      label="Department"
                      required
                      error={form.formState.errors.targetDepartmentName?.message}
                    >
                      <Input id="referral-target-department" aria-invalid={Boolean(form.formState.errors.targetDepartmentName)} {...form.register("targetDepartmentName")} placeholder="e.g. Cardiology" />
                    </ReferralFormField>
                    <div className="md:col-span-2">
                      <ReferralFormField id="referral-target-hospital" label="Hospital">
                        <Input id="referral-target-hospital" {...form.register("targetHospitalName")} placeholder="e.g. Manipal Hospital" />
                      </ReferralFormField>
                    </div>
                    {/* How to reach the outside doctor. On an External-Out
                        referral an email here sends them the referral. */}
                    <ReferralFormField
                      id="referral-target-doctor-email"
                      label="Doctor email"
                      error={form.formState.errors.targetDoctorEmail?.message}
                    >
                      <Input id="referral-target-doctor-email" type="email" autoComplete="off" aria-invalid={Boolean(form.formState.errors.targetDoctorEmail)} {...form.register("targetDoctorEmail")} placeholder="e.g. dr.sneha@hospital.com" />
                    </ReferralFormField>
                    <ReferralFormField
                      id="referral-target-doctor-phone"
                      label="Doctor phone"
                      error={form.formState.errors.targetDoctorPhone?.message}
                    >
                      <Input id="referral-target-doctor-phone" type="tel" inputMode="tel" autoComplete="off" aria-invalid={Boolean(form.formState.errors.targetDoctorPhone)} {...form.register("targetDoctorPhone")} placeholder="e.g. +91 98450 12345" />
                    </ReferralFormField>
                    {referralType === "External-Out" ? (
                      <p className="text-xs text-gray-500 dark:text-zinc-400 md:col-span-2">
                        With an email, the doctor is sent this referral with the patient&apos;s first name, the reason and notes, and your clinic&apos;s contact.
                      </p>
                    ) : null}
                  </div>
                )}
              </ReferralFormSection>

              <ReferralFormSection title="Clinical details">
                <ReferralFormField id="referral-diagnosis" label="Diagnosis">
                  <Input id="referral-diagnosis" {...form.register("diagnosis")} placeholder="e.g. Chronic plaque psoriasis" />
                </ReferralFormField>
                <ReferralFormField id="referral-reason" label="Reason for referral">
                  <Textarea id="referral-reason" {...form.register("reason")} placeholder="What the other doctor should look at, and why" rows={3} />
                </ReferralFormField>
                {/* `min` keeps past days out of the picker; the schema catches a
                    typed one. */}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <ReferralFormField
                    id="referral-target-appointment-date"
                    label="Preferred appointment date"
                    error={form.formState.errors.targetAppointmentDate?.message}
                  >
                    <Input
                      id="referral-target-appointment-date"
                      type="date"
                      min={getTodayIsoDate()}
                      aria-invalid={Boolean(form.formState.errors.targetAppointmentDate)}
                      {...form.register("targetAppointmentDate")}
                    />
                  </ReferralFormField>
                </div>
                <ReferralFormField id="referral-notes" label="Additional notes">
                  <Textarea id="referral-notes" {...form.register("notes")} placeholder="Anything else the receiving doctor should know" rows={2} />
                </ReferralFormField>
              </ReferralFormSection>

              {form.formState.errors.root?.message ? (
                <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-600 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400">
                  {form.formState.errors.root.message}
                </p>
              ) : null}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-6 py-4 dark:border-zinc-800">
              <Button type="button" variant="outline" className="rounded-full" onClick={() => setIsCreateOpen(false)} disabled={isCreating}>Cancel</Button>
              <Button type="submit" className="rounded-full" disabled={isCreating || !canManageReferrals}>
                {isCreating ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                {isCreating ? "Saving..." : "Create Referral"}
              </Button>
            </div>
          </form>
        </SheetContent>
      </Sheet>

      <ReferralDeclineDialog
        open={decliningReferral !== null}
        patientName={decliningReferral?.patientName}
        onClose={() => setDecliningReferral(null)}
        onConfirm={async (reason) => {
          if (!decliningReferral) return;
          await updateStatus(decliningReferral, "Declined", reason);
          setDecliningReferral(null);
        }}
      />
    </>
  );
}

const REFERRAL_TYPE_CHOICES: Array<{
  value: NewReferralFormValues["referralType"];
  hint: string;
}> = [
  { value: "Internal", hint: "To a doctor in this clinic" },
  { value: "External-Out", hint: "To another hospital" },
  { value: "External-In", hint: "From another hospital" },
];

function ReferralFormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3
        className="text-[0.6875rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500"
        style={{ fontWeight: 600 }}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A doctor with what they do, so two namesakes or a specialist are tellable apart. */
function DoctorOptionLabel({ doctor }: { doctor: AppointmentDoctorMeta }) {
  const detail = [doctor.specialization, doctor.departmentName].filter(Boolean).join(" · ");
  return (
    <span className="flex flex-col items-start text-left">
      <span>{doctor.fullName}</span>
      {detail ? (
        <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{detail}</span>
      ) : null}
    </span>
  );
}

function ReferralDetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A label over its value; an empty value reads "Not recorded" rather than "-". */
function ReferralDetailField({ label, value, multiline = false }: { label: string; value: string | null | undefined; multiline?: boolean }) {
  const text = value?.trim();
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gray-500 dark:text-zinc-400">{label}</dt>
      <dd
        className={`mt-0.5 text-sm ${text ? "text-gray-900 dark:text-white" : "text-gray-400 dark:text-zinc-500"} ${multiline ? "whitespace-pre-wrap break-words" : "truncate"}`}
        title={multiline ? undefined : text || undefined}
      >
        {text || "Not recorded"}
      </dd>
    </div>
  );
}

function ReferralDetailBody({ referral, isRefreshing }: { referral: Referral; isRefreshing: boolean }) {
  const status = referralStatusConfig(referral.status);
  const StatusIcon = status.icon;
  const type = typeConfig[referral.referralType];
  const TypeIcon = type?.icon ?? ArrowRightLeft;
  const toDetail = [referral.referredToDept, referral.referredToHospital].filter((part) => part?.trim()).join(" · ");

  return (
    <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5" aria-busy={isRefreshing}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline" className={`px-2 py-0.5 text-xs ${status.bg} ${status.text}`}>
          <StatusIcon className="mr-1 h-3.5 w-3.5" />
          {referral.status}
        </Badge>
        <Badge variant="outline" className={`px-2 py-0.5 text-xs ${statusToneBadge(resolveStatusTone(referral.urgency, urgencyTones))}`}>
          {referral.urgency}
        </Badge>
        <span className={`inline-flex items-center gap-1 text-xs ${type?.color ?? ""}`}>
          <TypeIcon className="h-3.5 w-3.5" />
          {type?.label ?? referral.referralType}
        </span>
        {isRefreshing ? (
          <span className="ml-auto inline-flex items-center gap-1 text-xs text-gray-500 dark:text-zinc-400">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Updating…
          </span>
        ) : null}
      </div>

      <ReferralDetailSection title="Referral">
        {/* Who sent the patient and where to, side by side with the direction
            between them — the one thing a referral is. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="min-w-0">
            <p className="text-xs text-gray-500 dark:text-zinc-400">From</p>
            <p className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }} title={referral.referredBy}>
              {referral.referredBy || "Not recorded"}
            </p>
            {referral.referredByDept ? (
              <p className="truncate text-xs text-gray-500 dark:text-zinc-400" title={referral.referredByDept}>{referral.referredByDept}</p>
            ) : null}
          </div>
          <ArrowRight className="h-4 w-4 shrink-0 text-gray-400 dark:text-zinc-500" aria-label="referred to" />
          <div className="min-w-0">
            <p className="text-xs text-gray-500 dark:text-zinc-400">To</p>
            <p className="truncate text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }} title={referral.referredTo}>
              {referral.referredTo || "Not recorded"}
            </p>
            {toDetail ? (
              <p className="truncate text-xs text-gray-500 dark:text-zinc-400" title={toDetail}>{toDetail}</p>
            ) : null}
          </div>
        </div>
        {referral.referralType !== "Internal" && (referral.targetDoctorEmail?.trim() || referral.targetDoctorPhone?.trim()) ? (
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
            <ReferralDetailField label="Doctor email" value={referral.targetDoctorEmail} />
            <ReferralDetailField label="Doctor phone" value={referral.targetDoctorPhone} />
          </dl>
        ) : null}
      </ReferralDetailSection>

      <ReferralDetailSection title="Clinical details">
        <dl className="space-y-3 rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
          <ReferralDetailField label="Diagnosis" value={referral.diagnosis} multiline />
          <ReferralDetailField label="Reason for referral" value={referral.reason} multiline />
          <ReferralDetailField label="Notes" value={referral.notes} multiline />
          {referral.feedbackNotes?.trim() ? (
            <ReferralDetailField label={referral.status === "Declined" ? "Reason for declining" : "Feedback"} value={referral.feedbackNotes} multiline />
          ) : null}
        </dl>
      </ReferralDetailSection>

      <ReferralDetailSection title="Dates">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
          <ReferralDetailField label="Referred on" value={formatReferralDate(referral.referralDate)} />
          <ReferralDetailField label="Appointment" value={formatReferralDate(referral.appointmentDate)} />
          <ReferralDetailField label="Completed on" value={formatReferralDate(referral.completedDate)} />
          <ReferralDetailField label="Branch" value={referral.branch} multiline />
        </dl>
      </ReferralDetailSection>
    </div>
  );
}

/**
 * A labelled field on the New Referral form.
 *
 * `required` marks what the schema will not save without, with a visible red
 * asterisk and a "(required)" that only screen readers hear. The error, when
 * there is one, sits directly under its own field.
 */
function ReferralFormField({
  id,
  label,
  required = false,
  error,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs text-gray-500 dark:text-zinc-400">
        {label}
        {required ? (
          <>
            <span aria-hidden="true" className="ml-0.5 text-red-500">
              *
            </span>
            <span className="sr-only"> (required)</span>
          </>
        ) : null}
      </label>
      {children}
      {error ? <p className="text-xs text-red-500">{error}</p> : null}
    </div>
  );
}

function ReferralsPageShimmer({ isHeaderPinned }: { isHeaderPinned: boolean }) {
  return (
    <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={`referrals-kpi-shimmer-${idx}`}
            className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4 space-y-2"
          >
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-7 w-14" />
            <Skeleton className="h-2.5 w-24" />
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black p-4 space-y-3">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-24 rounded-md" />
        </div>
        {Array.from({ length: 6 }).map((_, idx) => (
          <div key={`referrals-row-shimmer-${idx}`} className="grid grid-cols-5 gap-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
